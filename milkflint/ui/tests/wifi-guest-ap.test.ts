// Guest and IoT networks on an access point. Their VLAN ID and ports are VLANs & Ports' (vlans-ap.test.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blankNet,
  type GuestData,
  type NetData,
  newForm,
  removal,
  toChanges,
  validate,
} from '../src/features/wifi-guest/model.ts';

const data: GuestData = {
  radios: [{ name: 'radio0', band: '2g', on: true }],
  nets: [],
  wanZone: 'wan',
  lan: undefined,
  taken: [],
  dtim: undefined,
  sqm: true,
  mainSsid: 'Home',
  dnsIntercept: false,
};
const form = newForm('guest', 'visitors', data, []);
const fresh = blankNet(form, data);

test('an access point writes a bare network and the Wi-Fi only', () => {
  const changes = toChanges(form, fresh, data, true);
  assert.deepEqual([...new Set(changes.map((c) => c.config))].sort(), ['network', 'wireless']);
  const added = new Map(changes.flatMap((c) => (c.op === 'add' ? [[c.name, c.values]] : [])));
  assert.deepEqual(added.get('guest_dev'), {
    name: 'br-guest',
    type: 'bridge',
    bridge_empty: '1',
    ipv6: '0',
    milkflint_ipv6: '1',
  });
  assert.deepEqual(added.get('guest'), { proto: 'none', device: 'br-guest' });
  assert.equal(added.get('guest_radio0')?.['network'], 'guest');
});

const saved: NetData = {
  ...fresh,
  device: { '.name': 'guest_dev', '.type': 'device', name: 'br-guest', ports: ['eth1.30'] },
  iface: { '.name': 'guest', '.type': 'interface', proto: 'static', device: 'br-guest', ipaddr: ['192.168.9.1/24'] },
};

test('an access point drops the address a router gave it, and leaves the ports as VLANs & Ports set them', () => {
  const changes = toChanges(form, saved, data, true);
  assert.ok(changes.some((c) => c.op === 'set' && c.section === 'guest' && c.values['proto'] === 'none'));
  assert.ok(changes.some((c) => c.op === 'unset' && c.section === 'guest' && c.options.includes('ipaddr')));
  assert.ok(!changes.some((c) => c.op === 'set' && c.section === 'guest_dev' && 'ports' in c.values));
});

test('an access point asks for no router address', () => {
  assert.deepEqual(validate({ ...form, ipaddr: '' }, fresh, data, [], true), {});
});

const pool = { '.name': 'guest', '.type': 'dhcp', interface: 'guest', ignore: '0', dhcpv4: 'server' };

test('a hand-made access point that serves its own guest addresses keeps them', () => {
  const changes = toChanges(
    { ...form, shared: { ...form.shared, key: 'another-password' } },
    { ...saved, dhcp: pool },
    data,
    true,
  );
  assert.deepEqual(
    changes.filter((c) => c.config === 'network'),
    [],
  );
});

test('a leftover pool on a network without an address does not keep IPv6 on', () => {
  const bare = { ...saved, iface: { '.name': 'guest', '.type': 'interface', proto: 'none', device: 'br-guest' }, dhcp: pool };
  assert.ok(
    toChanges(form, bare, data, true).some((c) => c.op === 'set' && c.section === 'guest_dev' && c.values['ipv6'] === '0'),
  );
});

test('an access point turns IPv6 off on the guest bridge', () => {
  const added = toChanges(form, fresh, data, true).find((c) => c.op === 'add' && c.name === 'guest_dev');
  assert.equal(added?.op === 'add' ? added.values['ipv6'] : undefined, '0');
  assert.ok(
    toChanges(form, saved, data, true).some((c) => c.op === 'set' && c.section === 'guest_dev' && c.values['ipv6'] === '0'),
  );
  assert.ok(!toChanges(form, saved, data).some((c) => c.op === 'set' && c.section === 'guest_dev'));
});

test('a speed limit the access point does not show stops nothing', () => {
  const limited = { ...form, downMbit: '1.234', upMbit: '0.001' };
  assert.deepEqual(validate(limited, fresh, data, [], true), {});
  assert.ok(validate(limited, fresh, data, [])['guest-speed'] !== undefined);
});

test('removing on an access point leaves the own cable unassigned', () => {
  const own: NetData = { ...saved, device: { '.name': 'guest_dev', '.type': 'device', name: 'br-guest', ports: ['lan2'] } };
  const network = [{ '.name': 'lan_dev', '.type': 'device', type: 'bridge', name: 'br-lan', ports: ['lan1'] }];
  assert.ok(!removal(own, network, true).some((c) => c.op === 'set' && c.section === 'lan_dev'));
  assert.ok(removal(own, network).some((c) => c.op === 'set' && c.section === 'lan_dev'));
});
