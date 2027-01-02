// The order of All devices, and its filter by connection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Device } from '../src/features/clients/api.ts';
import { connectionKind, connectionKinds, FIRST_SORT, nextSort, type Sort, sortDevices } from '../src/features/clients/order.ts';

const wifi = (band: string, signal: number, connected: number, rate: number): Device['wifi'] =>
  ({ band, ssid: 'Home', signal, connected, rate }) as Device['wifi'];
const device = (mac: string, over: Partial<Device>): Device =>
  ({ mac, name: mac, online: true, network: 'lan', ...over }) as Device;
const devices = [
  device('a', { name: 'tv 10', ip: '192.168.1.100', wifi: wifi('5 GHz', -70, 50, 100), down: 9, up: 1 }),
  device('b', { name: 'TV 2', ip: '192.168.1.20', wifi: wifi('2.4 GHz', -40, 900, 50) }),
  device('c', { name: undefined, ip: '192.168.1.3', wired: { port: 'lan1', rate: 1000 } }),
  device('d', { name: 'old', ip: undefined, online: false }),
];
const order = (sort: Sort): string =>
  sortDevices(devices, sort)
    .map((d) => d.mac)
    .join('');

test('offline on the same network, by name however long ago', () => {
  const a = device('a', { online: false, seen: 1_700_000_000_000 });
  const b = device('b', { online: false, seen: 1_700_000_060_000 });
  assert.deepEqual(sortDevices([b, a], { key: 'connection', desc: false }), [a, b]);
});

test('each column sorts both ways, and a device without the value is last both ways', () => {
  // addresses by number, not by letter: .3, .20, .100
  assert.equal(order(FIRST_SORT), 'cbad');
  assert.equal(order({ key: 'address', desc: true }), 'abcd');
  assert.equal(order({ key: 'name', desc: false }), 'dbac');
  assert.equal(order({ key: 'name', desc: true }), 'abdc');
  assert.equal(order({ key: 'connection', desc: false }), 'badc');
  assert.equal(order({ key: 'signal', desc: true }), 'badc');
  assert.equal(order({ key: 'signal', desc: false }), 'abdc');
  assert.equal(order({ key: 'connected', desc: true }), 'badc');
  // what it uses now, then its link
  assert.equal(order({ key: 'speed', desc: true }), 'acbd');
});

test('the list it gets stays as it is', () => {
  sortDevices(devices, { key: 'name', desc: false });
  assert.equal(devices.map((d) => d.mac).join(''), 'abcd');
});

test('a click on a head turns it round, and a new one starts at its useful end', () => {
  assert.deepEqual(nextSort(FIRST_SORT, 'address'), { key: 'address', desc: true });
  assert.deepEqual(nextSort(FIRST_SORT, 'signal'), { key: 'signal', desc: true });
  assert.deepEqual(nextSort(FIRST_SORT, 'name'), { key: 'name', desc: false });
});

test('the filter offers what is there, and keeps the chosen one', () => {
  assert.deepEqual(connectionKinds(devices), ['2.4 GHz', '5 GHz', 'Wired']);
  assert.deepEqual(connectionKinds([], '6 GHz'), ['6 GHz']);
  assert.equal(connectionKind({ online: false, wifi: undefined }), undefined);
});
