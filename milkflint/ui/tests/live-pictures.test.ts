// The live pictures say what the router does, now and after a save.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asIs, curve, differs, place, preview, type Scene, split } from '@/components/live-picture/model';
import { decide, packetOf, ROUTER } from '@/features/firewall/decide';
import { parseFirewall } from '@/features/firewall/model';
import { packetScene } from '@/features/firewall/picture';
import { forwardsScene, withForward } from '@/features/port-forwards/picture';
import { forwardsSummary } from '@/features/port-forwards/summary';
import { queueText } from '@/features/sqm/picture-text';
import { blankForm } from '@/features/vpn-client/model';
import { vpnScene } from '@/features/vpn-client/picture';
import { freshAccess, type NetForm } from '@/features/wifi-guest/model';
import { guestScene } from '@/features/wifi-guest/picture';
import { airText, axis, chosenSpan } from '@/features/wifi/channel-air';
import { section } from './uci-fixture.ts';

const scene = (links: Scene['links']): Scene => ({
  nodes: [
    { id: 'a', col: 0, icon: 'device', label: 'A' },
    { id: 'b', col: 1, icon: 'router', label: 'B' },
  ],
  links,
  text: '',
});

test('a preview marks what comes and what goes', () => {
  const now = scene([{ id: 'x', from: 'a', to: 'b' }]);
  const next = scene([{ id: 'y', from: 'a', to: 'b' }]);
  assert.equal(differs(now, now), false);
  assert.deepEqual(
    preview(now, next).links.map((l) => [l.id, l.change]),
    [
      ['y', 'new'],
      ['x', 'gone'],
    ],
  );
  const blocked = scene([{ id: 'x', from: 'a', to: 'b', blocked: true }]);
  assert.equal(preview(now, blocked).links[0]?.change, 'new');
  assert.equal(asIs(now).links[0]?.change, 'same');
});

test('things lie side by side where there is room and on top of each other on a phone', () => {
  const { nodes } = scene([]);
  assert.equal(place(nodes, 800).across, true);
  const phone = place(nodes, 200);
  assert.equal(phone.across, false);
  const [a, b] = [phone.at.get('a'), phone.at.get('b')];
  assert.ok(a !== undefined && b !== undefined && b.y > a.y);
  const line = curve(a, b, false);
  assert.ok(line[0].y < line[3].y);
  assert.deepEqual(split(line, 1)[0][3], line[3]);
});

const vpnData = { devices: [{ mac: 'aa', name: 'TV', ip: '1' }], guestZones: [] };
const vpn = { ...blankForm({ sqm: false, wanRates: undefined }), enabled: true, endpointHost: 'vpn.example' };
const to = (s: Scene, from: string): string[] => s.links.filter((l) => l.from === from).map((l) => l.to);

test('VPN: a chosen device goes into the tunnel, the others straight out', () => {
  const s = vpnScene({ ...vpn, who: 'only', macs: ['aa'] }, vpnData, false);
  assert.deepEqual(to(s, 'aa'), ['vpn']);
  assert.deepEqual(to(s, 'home'), ['direct']);
  const except = vpnScene({ ...vpn, who: 'except', macs: ['aa'] }, vpnData, false);
  assert.deepEqual(to(except, 'aa'), ['direct']);
  assert.deepEqual(to(except, 'home'), ['vpn']);
  assert.deepEqual(to(vpnScene({ ...vpn, enabled: false }, vpnData, false), 'home'), ['direct']);
});

test('VPN: the kill switch stops them when the tunnel drops, without it they go straight out', () => {
  const kept = vpnScene({ ...vpn, killSwitch: true }, vpnData, true);
  assert.equal(kept.links.find((l) => l.from === 'vpn')?.blocked, true);
  assert.match(kept.text, /kill switch blocks internet access for your devices/);
  const spilled = vpnScene({ ...vpn, killSwitch: false }, vpnData, true);
  assert.deepEqual(to(spilled, 'home'), ['direct']);
  assert.match(spilled.text, /exposes the WAN IP address/);
});

const cfg = parseFirewall([
  section('defaults', 'defaults', { input: 'REJECT', output: 'ACCEPT', forward: 'REJECT' }),
  section('zone', 'zl', { name: 'lan', network: ['lan'], input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' }),
  section('zone', 'zw', { name: 'wan', network: ['wan'], input: 'REJECT', output: 'ACCEPT', forward: 'REJECT', masq: '1' }),
  section('forwarding', 'f', { src: 'lan', dest: 'wan' }),
  section('rule', 'some', { name: 'Work', src: 'wan', src_ip: ['203.0.113.7'], dest_port: '22', proto: 'tcp', target: 'ACCEPT' }),
  section('rule', 'web', { name: 'Web', src: 'wan', dest_port: '8000-8100', proto: 'tcp', target: 'ACCEPT' }),
  section('rule', 'off', { name: 'Off', src: 'wan', dest_port: '23', proto: 'tcp', target: 'ACCEPT', enabled: '0' }),
  section('rule', 'no', { name: 'No mail', src: 'lan', dest: 'wan', dest_port: '25', proto: 'tcp', target: 'REJECT' }),
  section('redirect', 'game', {
    name: 'Game',
    src: 'wan',
    src_dport: '25565',
    dest: 'lan',
    dest_ip: '192.168.8.20',
    proto: 'tcp',
    target: 'DNAT',
  }),
]);
const packet = { from: 'wan', to: ROUTER, proto: 'tcp', port: 22, family: 'ipv4' } as const;

test('firewall: rules first, then the zones, the port forwards and the policy', () => {
  const ssh = decide(cfg, packet);
  assert.deepEqual([ssh.allowed, ssh.by, ssh.maybe], [false, 'policy', ['Work']]);
  assert.deepEqual([decide(cfg, { ...packet, port: 8050 }).allowed, decide(cfg, { ...packet, port: 8050 }).name], [true, 'Web']);
  assert.equal(decide(cfg, { ...packet, port: 8050, proto: 'udp' }).allowed, false);
  assert.equal(decide(cfg, { ...packet, port: 23 }).allowed, false);
  assert.equal(decide(cfg, { ...packet, port: 25565 }).by, 'forward');
  assert.equal(decide(cfg, { ...packet, from: 'lan' }).allowed, true);
  assert.equal(decide(cfg, { ...packet, from: 'lan', to: 'wan', port: 443 }).by, 'zones');
  assert.equal(decide(cfg, { ...packet, from: 'lan', to: 'wan', port: 25 }).allowed, false);
  assert.equal(decide(cfg, { ...packet, to: 'lan', family: 'ipv6', port: 25565 }).allowed, false);
});

test('firewall: a rule is tried with a connection that it is about', () => {
  const web = cfg.rules.find((r) => r.name === 'Web');
  assert.ok(web !== undefined);
  assert.deepEqual(packetOf(web, cfg), { from: 'wan', to: ROUTER, proto: 'tcp', port: 8000, family: 'ipv4' });
  const s = packetScene(cfg, { ...packet, port: 22 });
  assert.equal(s.links[1]?.blocked, true);
  assert.match(s.text, /is stopped.*“Work” decides first/);
});

test('port forwards: a new one shows before it is saved, and a half-filled form shows nothing', () => {
  const of = (c: typeof cfg): Scene => forwardsScene(forwardsSummary(c, '203.0.113.9', undefined, undefined), (ip) => ip);
  const form = {
    name: 'NAS',
    proto: 'tcp',
    extPort: '',
    ip: '192.168.8.30',
    manual: false,
    intPort: '',
    srcIp: '',
    reflection: true,
    dmz: false,
    dmzConfirmed: false,
    routerConfirmed: false,
    src: 'wan',
    reserve: false,
  } as const;
  assert.equal(withForward(cfg, form, undefined), undefined);
  const next = withForward(cfg, { ...form, extPort: '5001' }, undefined);
  assert.ok(next !== undefined);
  const drawn = preview(of(cfg), of(next));
  assert.equal(drawn.nodes.find((x) => x.id === '192.168.8.30')?.change, 'new');
  assert.equal(drawn.nodes.find((x) => x.id === '192.168.8.20')?.change, 'same');
  const hidden = forwardsScene(forwardsSummary(cfg, '100.64.1.1', undefined, undefined), (ip) => ip);
  assert.equal(hidden.links[0]?.blocked, true);
});

test('guest network: a room with the doors that the firewall has', () => {
  const form = {
    id: 'guest',
    label: 'Guests',
    enabled: true,
    isolate: true,
    bands: {},
    downMbit: '50',
    upMbit: '',
  } as unknown as NetForm;
  const around = { radios: [], guests: undefined, others: [] };
  const s = guestScene(form, form, freshAccess, around);
  const open = (id: string): boolean => s.links.find((l) => l.to === id)?.blocked !== true;
  assert.deepEqual([open('internet'), open('home'), open('router'), open('two')], [true, false, false, false]);
  assert.equal(s.links.find((l) => l.to === 'internet')?.label, '↓ 50 Mbit/s');
  assert.match(guestScene(undefined, form, freshAccess, around).text, /isn’t on the router yet/);
});

test('Wi-Fi: the part of the air that a channel takes, and who shares it', () => {
  assert.deepEqual(chosenSpan({ band: '5g', channel: '36', width: '80' }), [5170, 5250]);
  assert.equal(chosenSpan({ band: '5g', channel: 'auto', width: '80' }), undefined);
  const line = axis('5g');
  assert.ok(line !== undefined);
  assert.equal(line.at(5170), 0);
  assert.equal(line.at(5835), 1);
  assert.ok(line.at(5300) < line.at(5500));
  const others = [{ id: 'x', span: [5170, 5190] as const, level: 0.5 }];
  assert.match(airText({ span: [5170, 5250], auto: false }, others, true), /One neighbor uses it too/);
  assert.match(airText({ span: [5735, 5815], auto: false }, others, true), /No neighbor/);
  assert.match(airText({ span: [5735, 5815], auto: false }, [], false), /Scan once/);
});

test('Smart Queue: the words follow the switch', () => {
  const off = { enabled: false, downloadMbit: '900', uploadMbit: '100' };
  assert.match(queueText(off, off, false), /waits behind/);
  assert.match(queueText(off, { ...off, enabled: true }, true), /get through at once/);
});
