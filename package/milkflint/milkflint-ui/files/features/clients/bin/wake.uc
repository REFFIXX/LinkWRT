// One Wake on LAN packet on each home network.
'use strict';

import { readfile } from 'fs';
import * as socket from 'socket';
import { internet_zones, is_mac } from '/usr/libexec/milkflint/device-control.uc';

export function can_wake(mac) {
	return type(mac) == 'string' && is_mac(lc(mac)) && mac != '00:00:00:00:00:00' && !(hex(substr(mac, 0, 2)) & 1);
};

export function packet(mac) {
	const address = replace(mac, /:/g, '');
	let bytes = 'ffffffffffff';
	for (let i = 0; i < 16; i++)
		bytes += address;
	return hexdec(bytes);
};

export function is_ethernet(dev) {
	return match(dev, /^[A-Za-z0-9_.-]+$/s) && trim(readfile(`/sys/class/net/${dev}/type`) ?? '') == '1';
};

// The networks at home: in a zone that is not the internet's, each device once.
export function home_networks(c, interfaces, is_ethernet) {
	const internet = internet_zones(c);
	const by_name = {}, outside = {}, home = [];
	for (let i in interfaces ?? [])
		by_name[i.interface] = i;
	c.foreach('firewall', 'zone', (z) => {
		const nets = type(z.network) == 'array' ? z.network : split(trim(z.network ?? ''), /[ \t]+/);
		for (let network in nets) {
			const i = by_name[network];
			if (!i)
				continue;
			if (internet[z.name]) {
				// With PPPoE the cable and the interface have different names.
				if (i.device) outside[i.device] = true;
				if (i.l3_device) outside[i.l3_device] = true;
			}
			else if (i.up)
				push(home, { network, dev: i.l3_device || i.device });
		}
	});
	const seen = {};
	return filter(home, (target) => {
		const dev = target.dev;
		if (!dev || outside[dev] || seen[dev] || !is_ethernet(dev))
			return false;
		seen[dev] = true;
		return true;
	});
};

export function send(mac, targets) {
	const bytes = packet(mac);
	const networks = [];
	for (let target in targets) {
		const s = socket.create(socket.AF_INET, socket.SOCK_DGRAM);
		if (!s)
			continue;
		if (s.setopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1) &&
			s.setopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, target.dev) &&
			s.send(bytes, 0, { address: '255.255.255.255', port: 9 }) == length(bytes))
			push(networks, target.network);
		s.close();
	}
	return networks;
};

let woke = -10;

export function wake(mac, c, interfaces, is_ethernet) {
	if (!can_wake(mac))
		return { ok: false, error: 'mac' };
	if (clock(true)[0] - woke < 2)
		return { ok: false, error: 'busy' };
	const targets = home_networks(c, interfaces, is_ethernet);
	if (!length(targets))
		return { ok: false, error: 'none' };
	const networks = send(mac, targets);
	if (!length(networks))
		return { ok: false, error: 'send' };
	woke = clock(true)[0];
	return { ok: true, networks };
};
