// Wake on LAN on the home networks, and only there.
'use strict';

import * as socket from 'socket';
import { connect } from 'ubus';
import { can_wake, home_networks, packet, wake } from '/usr/libexec/milkflint/wake.uc';

let failed = false;
function check(what, ok) {
	print(ok ? 'ok' : 'not ok', ` - ${what}\n`);
	failed = failed || !ok;
}

const mac = 'BC:24:11:00:00:01';
const bytes = hexdec('ffffffffffff' +
	'bc2411000001bc2411000001bc2411000001bc2411000001' +
	'bc2411000001bc2411000001bc2411000001bc2411000001' +
	'bc2411000001bc2411000001bc2411000001bc2411000001' +
	'bc2411000001bc2411000001bc2411000001bc2411000001');
check('the 102 bytes, also with capital letters', length(bytes) == 102 && packet(mac) == bytes && packet(lc(mac)) == bytes);
check('one device', can_wake(mac) && can_wake('02:00:00:00:00:01'));
for (let bad in [ null, 7, '', 'bc:24:11:00:00', 'bc:24:11:00:00:0g', mac + '\n', '00:00:00:00:00:00', '01:00:5e:00:00:fb', 'FF:FF:FF:FF:FF:FF' ])
	check(`refuses ${sprintf('%J', bad)}`, !can_wake(bad));

function firewall(zones) {
	return { foreach: (config, kind, visit) => {
		if (config == 'firewall' && kind == 'zone')
			for (let z in zones)
				visit(z);
	} };
}

const c = firewall([
	{ name: 'lan', network: [ 'lan', 'lan6', 'shared', 'under', 'down', 'tun' ] },
	{ name: 'guest', network: 'guest' },
	{ name: 'iot', network: 'vlan20' },
	{ name: 'wan', network: [ 'wan', 'wan2' ], masq: '0' },
	{ name: 'outside', network: 'wan6 other' },
	{ name: 'vpn', network: 'vpn', masq: '1' },
	{ name: 'remote', device: 'tailscale0' }
]);
const dump = [
	{ interface: 'lan6', up: true, l3_device: 'br-lan' },
	{ interface: 'lan', up: true, l3_device: 'br-lan', device: 'eth0' },
	{ interface: 'guest', up: true, device: 'br-guest' },
	{ interface: 'vlan20', up: true, l3_device: 'br-lan.20' },
	{ interface: 'wan', up: true, l3_device: 'pppoe-wan', device: 'eth1' },
	{ interface: 'wan2', up: true, device: 'eth2' },
	{ interface: 'wan6', up: true, device: 'eth3' },
	{ interface: 'other', up: true, device: 'eth4' },
	{ interface: 'vpn', up: true, device: 'wg0' },
	{ interface: 'tailscale', up: true, device: 'tailscale0' },
	{ interface: 'modem_4', up: true, device: 'usb0' },
	{ interface: 'shared', up: true, device: 'eth2' },
	{ interface: 'under', up: true, device: 'eth1' },
	{ interface: 'down', up: false, device: 'br-down' },
	{ interface: 'tun', up: true, device: 'tun0' }
];
const ethernet = (dev) => dev != 'tun0'; // type 65534
const targets = home_networks(c, dump, ethernet);
check('LAN once, Guest and the VLAN, nobody else', length(targets) == 3 &&
	targets[0].network == 'lan' && targets[0].dev == 'br-lan' &&
	targets[1].network == 'guest' && targets[1].dev == 'br-guest' &&
	targets[2].network == 'vlan20' && targets[2].dev == 'br-lan.20');
check('even LAN is out with masquerading', !length(home_networks(firewall([ { name: 'lan', network: 'lan', masq: '1' } ]), dump, ethernet)));
check('both devices of the internet line are out even when it is down', !length(home_networks(c, [
	{ interface: 'wan', up: false, device: 'eth1', l3_device: 'pppoe-wan' },
	{ interface: 'lan', up: true, device: 'pppoe-wan' },
	{ interface: 'under', up: true, device: 'eth1' }
], ethernet)));

const home = firewall([ { name: 'lan', network: [ 'guest', 'lan' ] } ]);
const local = [ { interface: 'lan', up: true, device: 'lo' } ];
const missing = [ { interface: 'guest', up: true, device: 'no-such-device' } ];
const ask = (m, nets) => wake(m, home, nets, ethernet);
check('a bad address', ask('bad', local).error == 'mac');
check('no network', ask(mac, []).error == 'none');
check('no such device', ask(mac, missing).error == 'send');

const ear = socket.create(socket.AF_INET, socket.SOCK_DGRAM);
check('listens on port 9', ear?.bind({ address: '0.0.0.0', port: 9 }));
const first = ask(mac, [ ...missing, ...local ]);
check('the other network still gets it', first.ok && join(' ', first.networks) == 'lan');
check('a bad address still comes first', ask('bad', local).error == 'mac');
check('too soon', ask(mac, local).error == 'busy');
check('the packet once', ear?.recv(1024, socket.MSG_DONTWAIT) == bytes && ear?.recv(1024, socket.MSG_DONTWAIT) == null);
sleep(2100);
check('after two seconds', ask(mac, local).ok && ear?.recv(1024, socket.MSG_DONTWAIT) == bytes);
ear?.close();

const bus = connect();
if (bus) {
	const call = (mac) => bus.call('milkflint.devices', 'wake', { mac });
	check('over ubus a bad address', call('bad')?.error == 'mac');
	check('over ubus no netifd, no network', call(mac)?.error == 'none');
	bus.disconnect();
}
exit(failed ? 1 : 0);
