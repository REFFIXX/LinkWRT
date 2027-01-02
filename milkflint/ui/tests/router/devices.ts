// All devices: a device with an address set on itself is in the list while its cable is in, also when it
// only talks to other devices at home and never to the router.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadClients } from '@/features/clients/api';
import { getWiredPorts } from '@/features/clients/devices-api';
import { editChanges, nameError, startName } from '@/features/clients/model';
import { MAC, startRouter, until } from './router.ts';

const router = await startRouter();
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const listed = async (): Promise<string[]> => (await loadClients()).data.devices.filter((d) => d.online).map((d) => d.mac);

test('two devices that only talk to each other are both online', async () => {
  // the router forgets their addresses, and they never ask it for anything
  router.sh('ip neigh flush all; ip netns exec phone ping -c 1 -W 2 192.168.1.102 >/dev/null');
  assert.equal(router.sh('ip -4 neigh show dev br-lan').includes(MAC.phone), false, 'the router has no address of it');
  const { devices } = (await loadClients()).data;
  const phone = devices.find((d) => d.mac === MAC.phone);
  assert.ok(phone, 'it is in the list');
  assert.equal(phone.online, true);
  assert.equal(phone.network, 'lan');
  assert.ok((await listed()).includes(MAC.laptop));
  const ports = await getWiredPorts();
  assert.equal(ports.get(MAC.phone)?.port, 'lan1');
  assert.equal(ports.get(MAC.laptop)?.port, 'lan2');
});

let writtenAt: number;

test('its address is there once it has talked to the router', async () => {
  assert.ok(router.online('phone'));
  writtenAt = Date.now();
  router.sh(`mkdir -p /tmp/milkflint
    up=$(cut -d. -f1 /proc/uptime)
    echo "{\\"at\\":$up,\\"devices\\":{\\"${MAC.phone}\\":$((up - 100))}}" > /tmp/milkflint/seen.json`);
  const phone = (await loadClients()).data.devices.find((d) => d.mac === MAC.phone);
  assert.equal(phone?.ip, '192.168.1.101');
  assert.equal(phone.seen, undefined);
});

test('a device that calls itself LG_Smart_Fridge2_open can be saved, and the DNS server knows the name', async () => {
  const name = startName('LG_Smart_Fridge2_open');
  assert.equal(name, 'LG_Smart_Fridge2_open');
  assert.equal(nameError(name), undefined);
  await router.save(editChanges(undefined, MAC.phone, name, true, '192.168.1.150'));
  await until('dnsmasq answers for the name', () =>
    router.sh(`nslookup ${name}.lan 127.0.0.1 2>&1 || true`).includes('192.168.1.150'),
  );
  const phone = (await loadClients()).data.devices.find((d) => d.mac === MAC.phone);
  assert.equal(phone?.name, name);
});

test('the cable out: it is not online any more', async () => {
  router.sh('ip netns exec phone ip link set eth0 down; ip neigh flush all');
  await until(
    'the port has forgotten it',
    () => !router.sh('ls /sys/class/net/br-lan/brif; bridge fdb show 2>/dev/null || true').includes(MAC.phone),
  );
  // a packet that was on its way can keep it in the list for a second more
  for (let i = 0; i < 10 && (await listed()).includes(MAC.phone); i++) await pause(1000);
  assert.equal((await listed()).includes(MAC.phone), false);
  const phone = (await loadClients()).data.devices.find((d) => d.mac === MAC.phone);
  assert.ok(phone?.seen !== undefined);
  assert.ok(Math.abs(phone.seen - (writtenAt - 100_000)) < 5000);
});

test('Live Traffic has the name that another server at home gave', async (t) => {
  // the kernel of GitHub's machines has no list of connections to read; every router and the PC have it
  if (router.sh('[ -e /proc/net/nf_conntrack ] && echo yes || echo no').trim() === 'no') {
    t.skip('this kernel has no /proc/net/nf_conntrack');
    return;
  }
  // as with a Pi-hole or a Technitium that gives out the addresses: this router has no lease of the laptop
  router.sh('uci set dhcp.lan.ignore=1; uci commit dhcp; : > /tmp/dhcp.leases; mkdir -p /tmp/milkflint');
  router.sh('touch /tmp/milkflint/lan-names.json.started');
  const host = { ips: ['192.168.1.102'], name: 'office-laptop.home.arpa', seen: Math.floor(Date.now() / 1000) };
  router.sh(`echo '${JSON.stringify({ hosts: { [MAC.laptop]: host } })}' > /tmp/milkflint/lan-names.json`);
  assert.ok(router.online('laptop'));
  await pause(6000);
  const seen = JSON.parse(router.sh('ubus call milkflint.trafficflow snapshot')) as {
    flows: { srcIp: string; device: string }[];
  };
  const flow = seen.flows.find((f) => f.srcIp === '192.168.1.102');
  assert.ok(flow, 'its connection is there');
  assert.equal(flow.device, 'office-laptop');
});
