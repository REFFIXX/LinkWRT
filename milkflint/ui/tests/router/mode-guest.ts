// Access point mode and back: guest and IoT networks return as the router had them, whatever changed
// on the access point. Home Wi-Fi and Wi-Fi passwords changed there stay changed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startRouter, until } from './router.ts';

const router = await startRouter();
const { sh } = router;
const get = (option: string): string => sh(`uci -q get ${option} || true`).trim();
const switched = (mode: string): boolean => {
  const status = sh('ubus call milkflint.mode status');
  return status.includes(`"mode": "${mode}"`) && status.includes('"switching": false');
};
const toMode = async (mode: 'ap' | 'router'): Promise<void> => {
  // the last switch's watchdog looks once more, 2 s after its switch ends: it would undo this one
  await until('the watchdog has gone', () => sh('pgrep -f "[m]ode-switch-watchdog" || echo none').trim() === 'none');
  const request =
    mode === 'router'
      ? { mode }
      : {
          mode,
          proto: 'static',
          ipaddr: '192.168.1.1',
          netmask: '255.255.255.0',
          gateway: '192.168.1.102',
          dns: [],
          bridge_offload: false,
        };
  sh(`ubus call milkflint.mode switch '${JSON.stringify(request)}'`);
  await until(`it is in ${mode} mode`, () => switched(mode), 180);
};

const wan = get('network.wan.device');
const network = (name: string, ports: string, address: string): string =>
  `uci set network.${name}_dev=device; uci set network.${name}_dev.name=br-${name}; uci set network.${name}_dev.type=bridge
   uci set network.${name}_dev.bridge_empty=1; ${ports === '' ? '' : `uci add_list network.${name}_dev.ports=${ports};`}
   uci set network.${name}=interface; uci set network.${name}.device=br-${name}
   ${address === '' ? `uci set network.${name}.proto=none` : `uci set network.${name}.proto=static; uci add_list network.${name}.ipaddr=${address}`}`;
const wifi = (name: string, net: string): string =>
  `uci set wireless.${name}=wifi-iface; uci set wireless.${name}.device=radio0; uci set wireless.${name}.mode=ap
   uci set wireless.${name}.network=${net}; uci set wireless.${name}.ssid=${name}; uci set wireless.${name}.key=first-password`;

sh(`touch /etc/config/wireless /etc/config/milkflint
  ${network('guest', 'lan1.30', '192.168.9.1/24')}
  ${network('guest2', '', '192.168.10.1/24')}
  ${network('guest4', '', '192.168.12.1/24')}
  uci set dhcp.guest=dhcp; uci set dhcp.guest.interface=guest; uci set dhcp.guest.start=100
  uci set milkflint.guest=guest_network; uci set milkflint.guest.vid=30
  uci set wireless.radio0=wifi-device; uci set wireless.radio0.band=2g
  ${wifi('home', 'lan')}
  ${wifi('guest_radio0', 'guest')}
  ${wifi('guest2_radio0', 'guest2')}
  ${wifi('guest4_radio0', 'guest4')}
  uci commit`);

test('a round trip brings guest and IoT networks back as they were', async () => {
  await toMode('ap');
  assert.equal(get('network.guest.proto'), 'none');
  assert.equal(get('network.guest.ipaddr'), '');
  // as the access point's pages would: the VLAN moves to the WAN port, passwords change, one network
  // is added and one removed and added again
  sh(`uci delete network.guest_dev.ports; uci add_list network.guest_dev.ports=${wan}.31; uci set milkflint.guest.vid=31
    uci set wireless.home.key=new-home-password; uci set wireless.guest_radio0.key=new-guest-password
    uci set milkflint.guest2=guest_network; uci set milkflint.guest2.vid=40; uci add_list network.guest2_dev.ports=${wan}.40
    ${network('guest3', `${wan}.50`, '')}
    ${wifi('guest3_radio0', 'guest3')}
    uci delete network.guest4; uci delete network.guest4_dev
    ${network('guest4', `${wan}.60`, '')}
    uci commit`);
  await toMode('router');

  assert.equal(get('network.guest_dev.ports'), 'lan1.30');
  assert.equal(get('milkflint.guest.vid'), '30');
  assert.equal(get('network.guest.proto'), 'static');
  assert.equal(get('network.guest.ipaddr'), '192.168.9.1/24');
  assert.equal(get('dhcp.guest.ignore'), '');
  assert.equal(get('network.guest2.ipaddr'), '192.168.10.1/24');
  assert.equal(get('network.guest2_dev.ports'), '');
  assert.equal(get('milkflint.guest2.vid'), '');
  assert.equal(get('wireless.home.key'), 'new-home-password');
  assert.equal(get('wireless.guest_radio0.key'), 'new-guest-password');
  assert.equal(get('wireless.guest_radio0.disabled'), '');
  for (const added of ['guest3', 'guest4']) {
    assert.equal(get(`wireless.${added}_radio0.disabled`), '1');
    assert.equal(get(`network.${added}`), '');
    assert.equal(get(`network.${added}_dev`), '');
  }
  assert.ok(!sh('uci show network').includes(`${wan}.`), 'no guest network is left on the internet port');
  assert.equal(sh('uci show milkflint_router | grep -E "network_|device_|\\.mode" || true').trim(), '');
});

test('with nothing saved for them, only the internet port is taken off', async () => {
  await toMode('ap');
  // as an access point switched by an older version: no guest settings kept
  sh(`uci -q delete milkflint_router.mode.nets_kept; uci -q delete milkflint_router.mode.nets
    uci -q delete network.guest.milkflint_kept
    uci add_list network.guest_dev.ports=${wan}.30; uci commit`);
  await toMode('router');
  assert.equal(get('network.guest_dev.ports'), 'lan1.30');
  assert.equal(get('wireless.guest_radio0.disabled'), '1');
  assert.equal(get('network.guest'), 'interface');
  assert.equal(get('wireless.guest2_radio0.disabled'), '');
});

const upgrade = 'sh /repo/package/milkflint/milkflint-ui/files/features/wifi-guest/uci-defaults';

test('what the switch page hides, or an access point could change, comes back', async () => {
  // guest5 has a cable of its own; iot is a network made in LuCI, with one too
  // back to a router's own settings after the case above
  sh(`touch /etc/config/sqm
    uci set network.guest.proto=static; uci add_list network.guest.ipaddr=192.168.9.1/24
    uci -q delete network.guest_dev.ipv6; uci -q delete network.guest2_dev.ipv6; uci -q delete network.guest4_dev.ipv6
    uci del_list network.@device[0].ports=lan1
    ${network('guest5', 'lan1', '192.168.13.1/24')}
    ${network('iot', 'lan9', '192.168.14.1/24')}
    ${wifi('guest5_radio0', 'guest5')}
    uci set wireless.guest5_radio0.disabled=1
    uci set sqm.guestq=queue; uci set sqm.guestq.interface=br-guest; uci set sqm.guestq.enabled=1
    uci set wireless.guest_radio0.disabled=0
    uci commit`);
  await toMode('ap');
  assert.equal(get('sqm.guestq.enabled'), '0');
  assert.equal(get('network.guest_dev.ipv6'), '0');
  // an upgrade on the access point adds no address pool
  sh(upgrade);
  assert.equal(get('dhcp.guest2'), '');
  // the access point's pages: guest5 is turned on, the custom network's port goes to a guest network
  sh(`uci set wireless.guest5_radio0.disabled=0; uci delete network.iot_dev.ports; uci add_list network.guest_dev.ports=lan9
    uci commit`);
  await toMode('router');
  assert.equal(get('sqm.guestq.enabled'), '1');
  assert.equal(get('network.guest_dev.ipv6'), '');
  assert.equal(get('network.iot_dev.ports'), 'lan9');
  assert.equal(get('network.guest_dev.ports'), 'lan1.30');
  assert.equal(get('wireless.guest5_radio0.disabled'), '1');
});

test('a network removed on the access point gives its cable back to the home network', async () => {
  await toMode('ap');
  sh(`uci delete network.guest5; uci delete network.guest5_dev; uci delete wireless.guest5_radio0; uci commit`);
  await toMode('router');
  assert.ok(get('network.@device[0].ports').split(' ').includes('lan1'));
});

test('a switch back that lost power halfway is finished by the next one', async () => {
  sh('cp /etc/config/network /tmp/router-network');
  await toMode('ap');
  // the power went after the network settings were written, and before the rest
  sh('cp /tmp/router-network /etc/config/network');
  await toMode('router');
  for (const name of ['guest', 'guest2']) assert.equal(get(`network.${name}`), 'interface', `${name} is still there`);
  assert.equal(get('network.guest.ipaddr'), '192.168.9.1/24');
});

test('an access point switched by an older version gets guest IPv6 back too, and the owner’s setting stays', async () => {
  await toMode('ap');
  // what an older version leaves: nothing saved for the networks and no IPv6 setting, and then the upgrade.
  // guest2 stands for a network whose IPv6 the owner turned off.
  sh(`uci delete milkflint_router.mode.nets_kept; uci delete milkflint_router.mode.nets
    uci delete network.guest.milkflint_kept; uci delete network.guest2.milkflint_kept
    uci delete network.guest_dev.ipv6; uci -q delete network.guest_dev.milkflint_ipv6
    uci set network.guest2_dev.ipv6=0; uci -q delete network.guest2_dev.milkflint_ipv6; uci commit`);
  sh(upgrade);
  assert.equal(get('network.guest_dev.ipv6'), '0');
  await toMode('router');
  assert.equal(get('network.guest_dev.ipv6'), '');
  assert.equal(get('network.guest2_dev.ipv6'), '0');
});

test('an upgrade on an access point set up by hand adds no address pool, and turns guest IPv6 off', () => {
  sh(`uci -q delete milkflint.mode.mode; uci set network.lan.gateway=192.168.1.2; uci set dhcp.lan.ignore=1
    uci -q delete dhcp.guest; uci -q delete network.guest_dev.ipv6; uci commit`);
  sh(upgrade);
  assert.equal(get('dhcp.guest'), '');
  assert.equal(get('network.guest_dev.ipv6'), '0');
});

test('a leftover address pool keeps guest IPv6 on only where the network has an address', () => {
  const ipv6After = (proto: string): string => {
    sh(`uci set dhcp.guest=dhcp; uci set dhcp.guest.interface=guest; uci set dhcp.guest.ignore=0; uci set dhcp.guest.dhcpv4=server
      uci set network.guest.proto=${proto}; uci -q delete network.guest_dev.ipv6; uci commit`);
    sh(upgrade);
    return get('network.guest_dev.ipv6');
  };
  assert.equal(ipv6After('static'), '');
  assert.equal(ipv6After('none'), '0');
});
