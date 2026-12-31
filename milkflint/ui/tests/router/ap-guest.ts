// A guest network on an access point, saved by the pages: what a guest device sends goes to the main
// router tagged with the VLAN ID, and it opens nothing on the access point.
//
// The laptop stands in for the main router: its cable is the trunk, at home untagged and VLAN 30
// tagged. The phone is a guest device on a cable of the guest network's own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadGuest } from '@/features/wifi-guest/api';
import { blankNet, newForm, toChanges } from '@/features/wifi-guest/model';
import { loadVlans } from '@/features/vlans/api';
import { draftFromVlan, saveVlanChanges, validateVlanDraft, type VlanDraft } from '@/features/vlans/model';
import { refreshRouterMode } from '@/lib/router-mode';
import { startRouter, until } from './router.ts';

const router = await startRouter();
const { sh } = router;
sh(`
  echo '{"model":{"id":"test","name":"Test"},"network":{"lan":{"ports":["lan1","lan2"],"protocol":"static"},"wan":{"device":"wan0","protocol":"dhcp"}}}' >/etc/board.json
  touch /etc/config/wireless
  for name in laptop router; do mkdir -p /tmp/$name; echo $name >/tmp/$name/index.html; done
  ip netns exec laptop uhttpd -h /tmp/laptop -p 80
  uhttpd -h /tmp/router -p 8080
`);

async function saveVlan(change: Partial<VlanDraft>): Promise<void> {
  const state = await loadVlans();
  const net = state.networks.find((n) => n.id === 'guest');
  assert.ok(net, 'the page shows the guest network');
  const draft = { ...draftFromVlan(net, state), ...change };
  assert.deepEqual(validateVlanDraft(draft, state), {});
  await router.save(saveVlanChanges(draft, state));
}

const phone = (command: string): string => sh(`ip netns exec phone ${command} 2>/dev/null || true`).trim();
const opens = (url: string): string => phone(`uclient-fetch -q -T 2 -O - ${url}`);

test('set up on the router, then on the access point, by the pages', async () => {
  const data = await loadGuest();
  const form = newForm('guest', 'visitors', data, []);
  await router.save(toChanges(form, blankNet(form, data), data));
  await saveVlan({ vid: '30', untaggedPorts: ['lan1'] });

  sh(
    `ubus call milkflint.mode switch '{"mode":"ap","proto":"static","ipaddr":"192.168.1.1","netmask":"255.255.255.0","gateway":"192.168.1.102","dns":[],"bridge_offload":false}'`,
  );
  await until(
    'it is an access point',
    () => {
      const status = sh('ubus call milkflint.mode status');
      return status.includes('"mode": "ap"') && status.includes('"switching": false');
    },
    180,
  );
  await refreshRouterMode();
  const onAp = await loadGuest();
  const net = onAp.nets.find((n) => n.form.id === 'guest');
  assert.ok(net);
  await router.save(toChanges(net.form, net, onAp, true));
  await saveVlan({ taggedPorts: ['lan2'] });
});

test('a guest device reaches the main router on the VLAN, tagged', async () => {
  sh(`ip -n laptop link add link eth0 name eth0.30 type vlan id 30
    ip -n laptop addr add 192.168.30.1/24 dev eth0.30; ip -n laptop link set eth0.30 up
    ip -n phone addr flush dev eth0; ip -n phone addr add 192.168.30.50/24 dev eth0
    ip -n phone route add default via 192.168.30.1`);
  await until('the phone opens a page on the main router', () => {
    // the container filters bridged frames (br_netfilter of its host); a router doesn't. Each time, because a
    // reload of the firewall after the save takes the rule away
    sh('nft insert rule inet fw4 forward iifname br-guest oifname br-guest accept');
    return opens('http://192.168.30.1/') === 'laptop';
  });
});

test('a guest device opens nothing on the access point', () => {
  // the setting only: /proc/sys is read-only in the container, so netifd can't apply it here (vm/mode.sh checks that)
  assert.equal(sh('uci get network.guest_dev.ipv6').trim(), '0');
  // through the access point's own address, as a device that takes it as its gateway
  sh('ip -n phone route add 192.168.1.1 dev eth0; ip -n phone route add 192.168.1.102 via 192.168.1.1');
  assert.equal(opens('http://192.168.1.1:8080/'), '', 'the access point, with its firewall on');
  assert.equal(opens('http://192.168.1.102/'), '', 'the home network, with the firewall on');
});

test('what a guest device reaches with the access point’s firewall off', (t) => {
  sh('/etc/init.d/firewall stop');
  t.diagnostic(`access point's page over its LAN address: ${opens('http://192.168.1.1:8080/')}`);
  t.diagnostic(`home network through the access point: ${opens('http://192.168.1.102/')}`);
});

test('back to router mode, the guest device is the router’s guest again', async () => {
  sh('/etc/init.d/firewall start');
  sh(`ubus call milkflint.mode switch '{"mode":"router"}'`);
  await until(
    'it is a router',
    () => {
      const status = sh('ubus call milkflint.mode status');
      return status.includes('"mode": "router"') && status.includes('"switching": false');
    },
    180,
  );
  const address = sh('uci get network.guest.ipaddr').trim().split('/')[0] ?? '';
  const device = address.replace(/1$/, '50');
  sh(`ip -n phone addr flush dev eth0; ip -n phone addr add ${device}/24 dev eth0; ip -n phone route add default via ${address}`);
  await until('the phone is on the internet', () => opens('http://198.51.100.80/cgi-bin/address') !== '', 60);
  assert.equal(opens('http://192.168.1.102/'), '', 'the home network');
});
