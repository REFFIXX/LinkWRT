import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ScannedNetwork } from '../src/features/wifi-scan/api.ts';
import {
  bestBand,
  joinable,
  type Joinable,
  joinKey,
  joinRows,
  removeUplinkChanges,
  savedUplink,
  securityFrom,
  stationSignal,
  type UplinkConfigs,
  type UplinkDraft,
  uplinkChanges,
  validateUplink,
} from '../src/features/wifi-uplink/model.ts';
import type { Change } from '../src/lib/api/uci.ts';
import { applied, section } from './uci-fixture.ts';
import { paths, toPoints } from '../src/components/charts/path.ts';
import { place, type Place } from '../src/components/charts/place.ts';

function readings(values: number[], state: Place = { history: [] }, peer = 'a'): Place {
  return values.reduce((s, dbm) => place(s, { peer, dbm }), state);
}

test('a gap leaves two dots at their own times', () => {
  const points = toPoints([25, undefined, 10], 50, 60);
  assert.equal(paths(points, true).line, 'M96.61 50.00 L96.61 50.00 M100.00 80.00 L100.00 80.00');
});

test('a passing peak cannot win, and the last ten readings count', () => {
  const walking = readings([-55, -56, -57, -58, -59, -60, -61, -62, -63, -64]);
  assert.equal(walking.best, undefined);
  assert.equal(walking.average, -59);
  const stopped = readings(Array<number>(10).fill(-60), walking);
  assert.equal(stopped.best, -60);
  assert.equal(readings(Array<number>(10).fill(-62), stopped).result, 'close');
  assert.equal(readings(Array<number>(10).fill(-63), stopped).result, 'weaker');
  assert.equal(readings(Array<number>(10).fill(-59), stopped).best, -59);
});

test('a noisy signal gets an answer at a spot, and none on the way', () => {
  const noise = [3, -2, 0, 4, -3, 2, -4, 1, 3, -2];
  assert.equal(readings(noise.map((n) => n - 65)).result, 'best');
  assert.equal(readings(noise.map((n, i) => n - 65 - i)).result, undefined);
});

test('a new peer or a gap starts ten fresh readings and keeps the best', () => {
  const first = readings(Array<number>(10).fill(-60));
  const moved = readings(Array<number>(9).fill(-70), first, 'b');
  assert.equal(moved.average, undefined);
  assert.equal(moved.best, -60);
  const lost = place(moved, undefined);
  assert.equal(lost.history.at(-1), undefined);
  assert.equal(readings([-70], lost, 'b').average, undefined);
  assert.equal(readings(Array<number>(10).fill(-70), lost, 'b').best, -60);
});

test('only a joined station supplies the signal', () => {
  const peer = { mac: 'A', signal: -66, signal_avg: -70 };
  assert.deepEqual(stationSignal([peer]), { peer: 'a', dbm: -66 });
  assert.equal(stationSignal([{ mac: 'A', signal_avg: -70 }])?.dbm, -70);
  assert.equal(stationSignal([{ ...peer, inactive: 60_000 }])?.dbm, -66); // beacons renew only the signal
  assert.equal(stationSignal([{ ...peer, signal: 0 }]), undefined);
  assert.equal(stationSignal([]), undefined);
});

const start = (): UplinkConfigs => ({
  wireless: [
    section('wifi-device', 'radio0', { band: '2g' }),
    section('wifi-device', 'radio1', { band: '5g' }),
    section('wifi-iface', 'default_radio1', { device: 'radio1', mode: 'ap', network: 'lan', ssid: 'Home' }),
  ],
  network: [section('interface', 'wan', { proto: 'dhcp', device: 'wan' }), section('interface', 'modem', { metric: '20' })],
  firewall: [
    section('zone', 'z0', { name: 'lan', network: ['lan'] }),
    section('zone', 'z1', { name: 'wan', network: ['wan', 'wan6'] }),
  ],
  mwan3: [
    section('interface', 'wan', { enabled: '1', family: 'ipv4', track_ip: ['1.1.1.1'] }),
    section('member', 'wan_m1', { interface: 'wan', metric: '1' }),
    section('policy', 'balanced', { use_member: ['wan_m1'] }),
    section('rule', 'default_rule_v4', { dest_ip: '0.0.0.0/0', family: 'ipv4', use_policy: 'balanced' }),
  ],
  milkflint: [],
});
const phone: UplinkDraft = { radio: 'radio1', ssid: 'Pixel', security: 'psk2', key: 'cookies and milk', failover: false };

function after(c: UplinkConfigs, changes: Change[]): UplinkConfigs {
  const next = applied(
    { wireless: c.wireless, network: c.network, firewall: c.firewall, mwan3: c.mwan3, milkflint: c.milkflint },
    changes,
  );
  return {
    wireless: next['wireless'] ?? [],
    network: next['network'] ?? [],
    firewall: next['firewall'] ?? [],
    mwan3: next['mwan3'] ?? [],
    milkflint: next['milkflint'] ?? [],
  };
}
function join(c: UplinkConfigs, d: UplinkDraft): UplinkConfigs {
  const r = uplinkChanges(c, d);
  assert.ok(r.ok);
  return after(c, r.changes);
}
const heard = (n: Partial<ScannedNetwork>): ScannedNetwork =>
  ({ ssid: 'x', band: '5g', channel: 36, signal: -50, security: { privacy: false }, ...n }) as ScannedNetwork;

test('it joins behind the firewall, after every other line, and the own Wi-Fi stays', () => {
  const c = join(start(), phone);
  assert.deepEqual(savedUplink(c), { ...phone, section: 'milk_uplink', network: 'wwan', enabled: true });
  const wwan = c.network.find((s) => s['.name'] === 'wwan');
  assert.equal(wwan?.['proto'], 'dhcp');
  assert.ok(Number(wwan['metric']) > 20);
  assert.deepEqual(c.firewall[1]?.['network'], ['wan', 'wan6', 'wwan']);
  assert.deepEqual(c.wireless.slice(0, 3), start().wireless);
  assert.deepEqual(c.mwan3, start().mwan3);
  // the guard knows which one to look after
  assert.equal(c.milkflint[0]?.['section'], 'milk_uplink');
});

test('without an internet zone it does not join', () => {
  assert.equal(uplinkChanges({ ...start(), firewall: [] }, phone).ok, false);
});

test('Multi-WAN takes it last, and leaving takes everything back', () => {
  const c = join(start(), { ...phone, failover: true });
  assert.equal(savedUplink(c)?.failover, true);
  const policy = c.mwan3.find((s) => s['.type'] === 'policy');
  assert.deepEqual(policy?.['use_member'], ['wan_m1', 'wifi_backup']);
  assert.equal(c.mwan3.find((s) => s['.name'] === 'wifi_backup')?.['metric'], '2');
  // Multi-WAN still runs then: without a last resort it would refuse all IPv6 (issue 151)
  const mwan3 = start().mwan3.map((s) => (s['.type'] === 'policy' ? { ...s, last_resort: 'default' } : s));
  assert.deepEqual(after(c, removeUplinkChanges(c)), { ...start(), mwan3 });
  // and turned off again
  assert.deepEqual(join(c, phone).mwan3, mwan3);
});

test('another network: what belonged to the old one goes', () => {
  const c = join(start(), phone);
  const open = join(c, { ...phone, ssid: 'Café', security: 'none', key: '' });
  const s = open.wireless.find((x) => x['.name'] === 'milk_uplink');
  assert.equal(s?.['key'], undefined);
  assert.equal(s?.['encryption'], 'none');
  assert.equal(open.network.length, c.network.length);
});

test('one that was joined in LuCI is known, and its interface keeps its name', () => {
  const c = start();
  c.wireless = [
    ...c.wireless,
    section('wifi-iface', 'wifinet2', {
      device: 'radio0',
      mode: 'sta',
      network: 'hotel',
      ssid: 'Hotel',
      encryption: 'none',
      bssid: 'aa',
    }),
  ];
  c.network = [...c.network, section('interface', 'hotel', { proto: 'dhcp' })];
  c.firewall = [c.firewall[0] ?? section('zone', 'x', {}), section('zone', 'z1', { name: 'wan', network: ['wan', 'hotel'] })];
  assert.equal(savedUplink(c)?.network, 'hotel');
  const next = join(c, phone);
  assert.equal(savedUplink(next)?.section, 'wifinet2');
  assert.deepEqual(next.network, c.network);
  assert.deepEqual(next.firewall, c.firewall);
  assert.equal(next.wireless.at(-1)?.['bssid'], undefined);
  // its interface is not ours to delete
  assert.deepEqual(after(c, removeUplinkChanges(c)).network, c.network);
});

test('how to join, from what was heard', () => {
  const rsn = (...akm: string[]): ScannedNetwork['security'] => ({ privacy: true, rsn: { ciphers: ['ccmp'], akm, mfp: null } });
  assert.equal(securityFrom(rsn('psk')), 'psk2');
  assert.equal(securityFrom(rsn('psk', 'sae')), 'sae-mixed');
  assert.equal(securityFrom(rsn('sae-ext', 'sae')), 'sae');
  assert.equal(securityFrom(rsn('owe')), 'owe');
  assert.equal(securityFrom(rsn('eap')), undefined);
  assert.equal(securityFrom({ privacy: true }), undefined);
  assert.equal(securityFrom({ privacy: false }), 'none');
  const list = joinable([
    heard({ ssid: 'A', signal: -80 }),
    heard({ ssid: 'A', signal: -60 }),
    heard({ ssid: 'B', signal: -40 }),
    heard({ ssid: null }),
  ]);
  assert.deepEqual(
    list.map((n) => [n.ssid, n.signal]),
    [
      ['B', -40],
      ['A', -60],
    ],
  );
});

const row = (ssid: string, band: Joinable['band'], signal: number, security: Joinable['security'] = 'psk2'): Joinable => ({
  ssid,
  band,
  signal,
  channel: 1,
  security,
});

test('a name is one row for all its bands, and an open one of that name is another', () => {
  const psk = { privacy: true, rsn: { ciphers: ['ccmp'], akm: ['psk'], mfp: null } };
  const found = joinable([
    heard({ ssid: 'Cafe', band: '2g', signal: -40 }),
    heard({ ssid: 'Cafe', band: '2g', signal: -60, security: psk }),
    heard({ ssid: 'Cafe', band: '5g', signal: -50, security: psk }),
  ]);
  assert.deepEqual(
    joinRows(found, 'all').map((r) => r.map((n) => [n.band, n.security])),
    [
      [['2g', 'none']],
      [
        ['5g', 'psk2'],
        ['2g', 'psk2'],
      ],
    ],
  );
  assert.notEqual(joinKey(row('Cafe', '2g', -40, 'none')), joinKey(row('Cafe', '2g', -40)));
  assert.equal(joinKey(row('Cafe', '2g', -40, 'sae')), joinKey(row('Cafe', '5g', -40)));
});

test('the strongest row is first, and one that cannot be joined is last', () => {
  const rows = joinRows(
    [
      { ...row('Staff', '5g', -30), security: undefined },
      row('Weak', '2g', -80),
      row('Hotel', '2g', -60),
      row('Hotel', '5g', -75),
    ],
    'all',
  );
  assert.deepEqual(
    rows.map((r) => r[0]?.ssid),
    ['Hotel', 'Weak', 'Staff'],
  );
});

test('a tap takes 5 or 6 GHz when that is good enough, and only the band of the filter', () => {
  const best = (all: Joinable[], band: Parameters<typeof joinRows>[1] = 'all'): string | undefined => {
    const [first] = joinRows(all, band);
    return first && bestBand(first)?.band;
  };
  assert.equal(best([row('Hotel', '2g', -40), row('Hotel', '5g', -70)]), '5g');
  assert.equal(best([row('Hotel', '2g', -40), row('Hotel', '5g', -71)]), '2g');
  assert.equal(best([row('Hotel', '2g', -80), row('Hotel', '5g', -75)]), '5g');
  assert.equal(best([row('Hotel', '2g', -40), row('Hotel', '5g', -60)], '2g'), '2g');
});

test('a radio that is off is turned on, and brings back nothing that was off with it', () => {
  const c = start();
  c.wireless = [
    section('wifi-device', 'radio0', { band: '2g' }),
    section('wifi-device', 'radio1', { band: '5g', disabled: '1' }),
    section('wifi-device', 'radio2', { band: '6g', disabled: '1' }),
    section('wifi-iface', 'default_radio0', { device: 'radio0', mode: 'ap' }),
    section('wifi-iface', 'default_radio1', { device: 'radio1', mode: 'ap' }),
    section('wifi-iface', 'guest', { device: 'radio1', mode: 'ap', disabled: '0' }),
    section('wifi-iface', 'default_radio2', { device: 'radio2', mode: 'ap' }),
    section('wifi-iface', 'mlo_on', { device: ['radio0', 'radio1'], mode: 'ap', mlo: '1' }),
    section('wifi-iface', 'mlo_off', { device: ['radio1', 'radio2'], mode: 'ap', mlo: '1' }),
  ];
  const off = (u: UplinkConfigs): string[] => u.wireless.filter((s) => s['disabled'] === '1').map((s) => s['.name']);
  const next = join(c, phone);
  assert.deepEqual(off(next), ['radio2', 'default_radio1', 'guest', 'mlo_off']);
  assert.equal(next.wireless.find((s) => s['.name'] === 'radio1')?.['disabled'], '0');
  assert.equal(savedUplink(next)?.enabled, true);
  // the radio of the other band is on: nothing changes there
  assert.deepEqual(join(c, { ...phone, radio: 'radio0' }).wireless.slice(0, -1), c.wireless);
});

test('a joined network that moves to a radio that is off is not turned off with it', () => {
  const c = join(start(), phone);
  c.wireless = c.wireless.map((s) =>
    s['.name'] === 'radio1' ? section('wifi-device', 'radio1', { band: '5g', disabled: '1' }) : s,
  );
  const next = join(c, phone);
  assert.equal(savedUplink(next)?.enabled, true);
  assert.equal(next.wireless.find((s) => s['.name'] === 'default_radio1')?.['disabled'], '1');
});

test('a password that cannot be right is refused', () => {
  assert.deepEqual(validateUplink(phone), {});
  assert.notEqual(validateUplink({ ...phone, key: 'short' }).key, undefined);
  assert.notEqual(validateUplink({ ...phone, ssid: 'å'.repeat(17) }).ssid, undefined);
  assert.deepEqual(validateUplink({ ...phone, security: 'none', key: '' }), {});
});

test('a repeater of the home network is not an internet line, and stays', () => {
  const c = start();
  const repeater = section('wifi-iface', 'wds', { device: 'radio0', mode: 'sta', wds: '1', network: 'lan', ssid: 'Home' });
  c.wireless = [...c.wireless, repeater];
  assert.equal(savedUplink(c), undefined);
  assert.deepEqual(removeUplinkChanges(c), []);
  const next = join(c, phone);
  assert.equal(savedUplink(next)?.ssid, 'Pixel');
  assert.deepEqual(
    next.wireless.find((s) => s['.name'] === 'wds'),
    repeater,
  );
  // and leaving takes only the line away
  assert.deepEqual(after(next, removeUplinkChanges(next)).wireless, c.wireless);
});

test('a modem that is called wwan keeps its name and its settings', () => {
  const c = start();
  const modem = section('interface', 'wwan', { proto: 'qmi', device: '/dev/cdc-wdm0', apn: 'internet' });
  c.network = [...c.network, modem];
  c.firewall = [c.firewall[0] ?? section('zone', 'x', {}), section('zone', 'z1', { name: 'wan', network: ['wan', 'wwan'] })];
  const next = join(c, phone);
  assert.equal(savedUplink(next)?.network, 'wwan_wifi');
  assert.deepEqual(
    next.network.find((s) => s['.name'] === 'wwan'),
    modem,
  );
  const left = after(next, removeUplinkChanges(next));
  assert.deepEqual(left.network, c.network);
  assert.deepEqual(left.firewall, c.firewall);
});
