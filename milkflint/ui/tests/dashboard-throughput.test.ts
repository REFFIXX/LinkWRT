import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NetworkDevice, NetworkInterface } from '../src/lib/api/network.ts';
import { rate, wanCounterDevice, wirelessRates } from '../src/features/dashboard/throughput.ts';

const wan = { interface: 'wan', device: 'uplink', l3_device: 'uplink', up: true, proto: 'dhcp' };
const port = { statistics: { rx_bytes: 1e9, tx_bytes: 1e6 } };
const devices: Record<string, NetworkDevice> = { uplink: { type: '8021q', parent: 'lan2' }, lan2: port };

test('a dedicated VLAN WAN uses its parent port for offloaded traffic', () => {
  assert.equal(wanCounterDevice(wan, devices, [wan]), 'lan2');
  const ppp = { ...wan, l3_device: 'pppoe-wan', proto: 'pppoe' };
  assert.equal(wanCounterDevice(ppp, devices, [ppp]), 'lan2');
  const tagged = { ...wan, device: 'lan2.300', l3_device: 'lan2.300' };
  assert.equal(wanCounterDevice(tagged, { lan2: port, 'lan2.300': {} }, [tagged]), 'lan2');
});

test('VLANs sharing a trunk keep separate counters', () => {
  const local: NetworkInterface = { ...wan, interface: 'lan', device: 'lan2', l3_device: 'lan2' };
  assert.equal(wanCounterDevice(wan, devices, [wan, local]), 'uplink');
  assert.equal(wanCounterDevice(wan, { ...devices, other: { type: '8021ad', parent: 'lan2' } }, [wan]), 'uplink');
  assert.equal(wanCounterDevice(wan, { ...devices, 'br-lan': { 'bridge-members': ['lan2'] } }, [wan]), 'uplink');
  assert.equal(wanCounterDevice(wan, { ...devices, 'lan2.22': {} }, [wan]), 'uplink');
});

test('ordinary WAN, missing statistics and non-VLAN links retain their usual source', () => {
  assert.equal(wanCounterDevice(undefined, devices, []), undefined);
  const ppp = { ...wan, device: 'lan2', l3_device: 'pppoe-wan', proto: 'pppoe' };
  assert.equal(wanCounterDevice(ppp, { lan2: port }, [ppp]), 'pppoe-wan');
  assert.equal(wanCounterDevice(wan, { ...devices, lan2: {} }, [wan]), 'uplink');
  assert.equal(wanCounterDevice(wan, { ...devices, uplink: { parent: 'lan2', type: 'macvlan' } }, [wan]), 'uplink');
});

test('a provider VLAN with an omitted type still respects a shared parent', () => {
  const named = { ...devices, uplink: { parent: 'lan2' } };
  assert.equal(wanCounterDevice(wan, named, [wan]), 'lan2');
  assert.equal(wanCounterDevice(wan, { ...named, sibling: { parent: 'lan2' } }, [wan]), 'uplink');
  assert.equal(wanCounterDevice(wan, { ...named, lan2: { ...port, 'bridge-members': ['lan4'] } }, [wan]), 'uplink');
});

const link = (mac: string, tx: number, rx: number, connected = 30) => ({
  mac,
  tx: { bytes: tx },
  rx: { bytes: rx },
  connected_time: connected,
});
const first = [{ ifname: 'ap0', stations: [link('AA', 10, 20), link('BB', 100, 200)] }];
const none = (): undefined => undefined;
const prior = wirelessRates(first, undefined, 0, none).counters;

test('offloaded Wi-Fi rates include each station once and keep multicast traffic', () => {
  const next = [{ ifname: 'ap0', stations: [link('aa', 110, 30), link('BB', 400, 220)] }];
  const rates = wirelessRates(next, prior, 2, (_, dir) => (dir === 'tx' ? 100 : 150));
  assert.deepEqual(rates.clients.get('aa'), { down: 400, up: 40 });
  assert.deepEqual(rates.clients.get('bb'), { down: 1200, up: 80 });
  assert.deepEqual(rates.radios.get('ap0'), { down: 1600, up: 150 });
});

test('a new link or a counter reset cannot produce a traffic spike', () => {
  const next = [
    { ifname: 'ap0', stations: [link('AA', 1e9, 1e9, 1), link('BB', 10, 30)] },
    { ifname: 'ap1', stations: [link('BB', 1e9, 1e9)] },
  ];
  const rates = wirelessRates(next, prior, 2, none);
  assert.equal(rates.radios.get('ap0')?.up, undefined);
  assert.equal(rates.radios.get('ap1')?.down, undefined);
  assert.equal(rates.clients.get('bb')?.down, undefined);
  assert.equal(rate(0, 1000000, 0.1), undefined);
});

test('multi-link traffic uses independent counters and falls back to the AP when data is missing', () => {
  const before = [...first, { ifname: 'ap1', stations: [link('AA', 500, 300)] }];
  const previous = wirelessRates(before, undefined, 0, none).counters;
  const next = [
    { ifname: 'ap0', stations: [link('AA', 20, 40)] },
    { ifname: 'ap1', stations: [link('AA', 540, 310)] },
  ];
  const rates = wirelessRates(next, previous, 1, none);
  assert.deepEqual(rates.clients.get('aa'), { down: 400, up: 240 });
  assert.deepEqual(rates.radios.get('ap1'), { down: 320, up: 80 });
  assert.deepEqual(wirelessRates([{ ifname: 'ap0', stations: [] }], prior, 2, () => 600).radios.get('ap0'), {
    down: 600,
    up: 600,
  });
});

test('each access point can have a different source for its best estimate', () => {
  const initial = [
    { ifname: 'a', stations: [link('aa', 0, 0)] },
    { ifname: 'b', stations: [link('bb', 0, 0)] },
  ];
  const next = [
    { ifname: 'a', stations: [link('aa', 100, 0)] },
    { ifname: 'b', stations: [link('bb', 5, 0)] },
  ];
  const before = wirelessRates(initial, undefined, 0, none).counters;
  const rates = wirelessRates(next, before, 1, (dev) => (dev === 'a' ? 100 : 1000));
  assert.equal(rates.radios.get('a')?.down, 800);
  assert.equal(rates.radios.get('b')?.down, 1000);
});
