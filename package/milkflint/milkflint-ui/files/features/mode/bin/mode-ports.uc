'use strict';

import { access, readfile } from 'fs';

export function wan_device_info(c) {
	let board;
	try {
		board = json(readfile('/etc/board.json') ?? '{}');
	}
	catch (e) {
		board = {};
	}
	const dev = c.get('network', 'wan', 'device') ?? c.get('milkflint_router', 'mode', 'wan_device') ?? c.get('milkflint_router', 'mode', 'port') ?? board?.network?.wan?.device;
	if (type(dev) != 'string' || !match(dev, /^[A-Za-z0-9][A-Za-z0-9_.-]*$/s))
		return null;
	let parent = dev;
	c.foreach('network', 'device', (s) => {
		if (s.name == dev && s.type == '8021q')
			parent = s.ifname;
	});
	if (type(parent) != 'string' || !match(parent, /^[A-Za-z0-9][A-Za-z0-9_.-]*$/s))
		return null;
	let base = parent;
	const vm = match(parent, /^([A-Za-z0-9_-]+)\.([0-9]+)$/s);
	if (vm) {
		const vid = +vm[2];
		if (vid < 1 || vid > 4094)
			return null;
		base = vm[1];
	}
	else if (index(parent, '.') >= 0) {
		return null;
	}
	// the switch hangs on this one inside the router (DSA): no cable goes in
	if (base == c.get('network', 'lan', 'device') || access(`/sys/class/net/${base}/dsa/tagging`))
		return null;
	return { device: dev, port: base, vlan: vm ? +vm[2] : null };
};

export function wan_port(c) {
	return wan_device_info(c)?.port ?? null;
};

export function wan_queues(c, port) {
	const device = c.get('network', 'wan', 'device');
	const pppoe = c.get('network', 'wan', 'proto') == 'pppoe';
	const queues = [];
	c.foreach('sqm', 'queue', (q) => {
		if (q.enabled != '1' || !q.interface)
			return;
		if (q.interface == port || q.interface == device ||
		    (pppoe && q.interface == 'pppoe-wan'))
			push(queues, q['.name']);
	});
	return queues;
};
