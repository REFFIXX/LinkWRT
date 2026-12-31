// VLANs & Ports on an access point: it writes the cable ports and the VLAN ID, nothing a router gives.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftFromVlan, parseVlanState, saveVlanChanges, validateVlanDraft } from '../src/features/vlans/model.ts';
import type { NetworkInterface } from '../src/lib/api/network.ts';
import { flint4Ports } from './flint4-ports.ts';
import { section } from './uci-fixture.ts';
import { EMPTY_PENDING } from '@/features/vlans/pending';
import { roomsOf, roomsText } from '@/features/vlans/rooms';

const inputs = (ap: boolean) => ({
  ap,
  network: [
    section('interface', 'wan', { proto: 'none', auto: '0' }),
    section('device', 'br_lan', { type: 'bridge', name: 'br-lan', ports: ['lan2', 'lan3', 'wan'] }),
    section('interface', 'lan', { proto: 'dhcp', device: 'br-lan' }),
    section('device', 'guest_dev', { type: 'bridge', name: 'br-guest', ports: ['wan.30'] }),
    section('interface', 'guest', { proto: 'none', device: 'br-guest' }),
  ],
  dhcp: [] as ReturnType<typeof section>[],
  firewall: [],
  wireless: [
    section('wifi-device', 'radio0', { band: '2g' }),
    section('wifi-iface', 'guest_radio0', { device: 'radio0', mode: 'ap', ssid: 'Visitors', network: 'guest' }),
  ],
  milkflint: [section('guest_network', 'guest', { vid: '30' })],
  devices: { wan: { carrier: true }, lan2: { carrier: true }, lan3: { carrier: false } },
  interfaces: [] as NetworkInterface[],
  builtin: [...flint4Ports],
});

const state = parseVlanState(inputs(true));
const guest = state.networks.find((n) => n.id === 'guest');
assert.ok(guest !== undefined);
const draft = draftFromVlan(guest, state);

test('guest networks are listed, and the WAN port is a port like the others', () => {
  assert.deepEqual(guest.taggedPorts, ['wan']);
  assert.equal(
    state.ports.some((p) => p.isWan),
    false,
  );
  // a router keeps upstream's rules
  assert.equal(
    parseVlanState(inputs(false)).networks.some((n) => n.id === 'guest'),
    false,
  );
  assert.equal(parseVlanState(inputs(false)).ports.find((p) => p.device === 'wan')?.isWan, true);
});

test('a save writes the ports and the VLAN ID only', () => {
  const changes = saveVlanChanges({ ...draft, vid: '31', taggedPorts: ['wan', 'lan3'] }, state);
  assert.deepEqual(
    changes.map((c) => c.config),
    ['network', 'milkflint'],
  );
  const ports = changes[0];
  assert.deepEqual(ports?.op === 'set' ? ports.values : undefined, { ports: ['wan.31', 'lan3.31'] });
  const meta = changes[1];
  assert.deepEqual(meta?.op === 'set' ? Object.keys(meta.values).sort() : undefined, ['label', 'vid']);
});

test('no address or pool is asked for, and a plugged-in home port is not taken', () => {
  assert.deepEqual(validateVlanDraft(draft, state), {});
  // wan and lan2 have a cable, so either may be the link to the main router
  assert.ok(validateVlanDraft({ ...draft, untaggedPorts: ['wan'] }, state).untaggedPorts !== undefined);
  assert.ok(validateVlanDraft({ ...draft, untaggedPorts: ['lan2'] }, state).untaggedPorts !== undefined);
  assert.equal(validateVlanDraft({ ...draft, untaggedPorts: ['lan3'] }, state).untaggedPorts, undefined);
});

test('a network tagged by hand, with no stored ID, shows its tag and leaves it on a change', () => {
  const input = inputs(true);
  input.network[3] = section('device', 'guest_dev', { type: 'bridge', name: 'br-guest', ports: ['lan3.40'] });
  input.milkflint = [section('guest_network', 'guest', { label: 'Visitors' })];
  const hand = parseVlanState(input);
  const net = hand.networks.find((n) => n.id === 'guest');
  assert.ok(net !== undefined);
  assert.equal(net.vid, 40);
  const changes = saveVlanChanges({ ...draftFromVlan(net, hand), vid: '41' }, hand);
  assert.deepEqual(changes[0]?.op === 'set' ? changes[0].values['ports'] : undefined, ['lan3.41']);
  // two different tags: no guess
  input.network[3] = section('device', 'guest_dev', { type: 'bridge', name: 'br-guest', ports: ['lan3.40', 'lan2.50'] });
  assert.equal(parseVlanState(input).networks.find((n) => n.id === 'guest')?.vid, null);
});

test('a VLAN ID with no tagged port is refused', () => {
  assert.ok(validateVlanDraft({ ...draft, taggedPorts: [] }, state).taggedPorts !== undefined);
  assert.equal(validateVlanDraft({ ...draft, vid: '', taggedPorts: [] }, state).taggedPorts, undefined);
});

const portsSaved = (changes: ReturnType<typeof saveVlanChanges>): unknown => {
  const c = changes.find((x) => x.op === 'set' && x.section === 'guest_dev');
  return c?.op === 'set' ? c.values['ports'] : undefined;
};
const guestOf = (input: ReturnType<typeof inputs>) => {
  const parsed = parseVlanState(input);
  const net = parsed.networks.find((n) => n.id === 'guest');
  assert.ok(net !== undefined);
  return { parsed, draft: draftFromVlan(net, parsed) };
};

test('a home port is never the internet port, whatever an unused wan interface names', () => {
  const input = inputs(true);
  input.network[0] = section('interface', 'wan', { proto: 'none', device: 'wan' });
  assert.equal(parseVlanState(input).ports.find((p) => p.device === 'wan')?.isWan, false);
});

test('a new VLAN ID replaces every old tag, so two VLANs are never joined', () => {
  const input = inputs(true);
  input.network[3] = section('device', 'guest_dev', { type: 'bridge', name: 'br-guest', ports: ['lan2.40', 'lan3.50', 'wg0'] });
  const { parsed, draft: d } = guestOf(input);
  assert.deepEqual(portsSaved(saveVlanChanges({ ...d, vid: '60', taggedPorts: ['wan'] }, parsed)), ['wg0', 'wan.60']);
});

test('a port whose link is unknown counts as in use', () => {
  const input = inputs(true);
  input.devices = {} as typeof input.devices;
  const { parsed, draft: d } = guestOf(input);
  assert.ok(validateVlanDraft({ ...d, untaggedPorts: ['lan3'] }, parsed).untaggedPorts !== undefined);
});

test('a router address left by an older version goes with the save', () => {
  const input = inputs(true);
  input.network[4] = section('interface', 'guest', { proto: 'static', device: 'br-guest', ipaddr: ['192.168.9.1/24'] });
  const { parsed, draft: d } = guestOf(input);
  const changes = saveVlanChanges(d, parsed);
  assert.ok(changes.some((c) => c.op === 'set' && c.section === 'guest' && c.values['proto'] === 'none'));
  assert.ok(changes.some((c) => c.op === 'unset' && c.section === 'guest' && c.options.includes('ipaddr')));
});

test('a leftover pool stops a save only where the network has an address to serve from', () => {
  const input = {
    ...inputs(true),
    dhcp: [section('dhcp', 'guest', { interface: 'guest', ignore: '0', dhcpv4: 'server' })],
  };
  const bare = guestOf(input);
  assert.equal(validateVlanDraft({ ...bare.draft, vid: '31' }, bare.parsed).vid, undefined);
  input.network[4] = section('interface', 'guest', { proto: 'static', device: 'br-guest', ipaddr: ['192.168.9.1/24'] });
  const serving = guestOf(input);
  assert.ok(validateVlanDraft({ ...serving.draft, vid: '31' }, serving.parsed).vid !== undefined);
});

test('a network with a port of its own saves with its stored ID', () => {
  assert.equal(validateVlanDraft({ ...draft, taggedPorts: [], untaggedPorts: ['lan3'] }, state).taggedPorts, undefined);
});

test('the rooms of an access point say nothing about what each can reach', () => {
  const rooms = roomsOf(state, EMPTY_PENDING);
  assert.ok(rooms.length > 1 && rooms.every((r) => r.upstream));
  assert.match(roomsText(rooms, rooms, false), /main router decides/);
  const router = roomsOf(parseVlanState(inputs(false)), EMPTY_PENDING);
  assert.ok(router.every((r) => !r.upstream));
  assert.doesNotMatch(roomsText(router, router, false), /main router/);
});
