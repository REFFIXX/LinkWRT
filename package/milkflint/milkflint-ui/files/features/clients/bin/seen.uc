// Who was heard since this start of the router, in seconds of uptime.
'use strict';

import { readfile } from 'fs';
import { mac_ok } from '/usr/libexec/milkflint/watch.uc';

export const FILE = '/tmp/milkflint/seen.json';
export const EVERY = 60;
export const OLD = 600;
export const MAX = 512;

export function learned(fdb) {
	const out = [];
	// struct __fdb_entry: address, port, our own, age, and the rest of the port
	for (let i = 0; i + 16 <= length(fdb); i += 16) {
		if (ord(fdb, i + 7))
			continue;
		const mac = sprintf('%02x:%02x:%02x:%02x:%02x:%02x', ord(fdb, i), ord(fdb, i + 1), ord(fdb, i + 2), ord(fdb, i + 3), ord(fdb, i + 4), ord(fdb, i + 5));
		push(out, { mac, port: ord(fdb, i + 6) + 256 * ord(fdb, i + 12) });
	}
	return out;
};

export function load(path, up) {
	const empty = { at: null, devices: {} };
	let s;
	try { s = json(readfile(path) ?? 'null'); }
	catch (e) { return empty; }
	if (type(s?.at) != 'int' || s.at < 0 || s.at > up || up - s.at > OLD ||
		type(s.devices) != 'object' || length(s.devices) > MAX)
		return empty;
	for (let mac, t in s.devices)
		if (!mac_ok(mac) || type(t) != 'int' || t < 0 || t > s.at)
			return empty;
	return s;
};

export function note(seen, macs, up) {
	seen.at = up;
	for (let mac in macs)
		if (type(mac) == 'string' && mac_ok(lc(mac)))
			seen.devices[lc(mac)] = up;
	const all = keys(seen.devices);
	if (length(all) > MAX) {
		sort(all, (a, b) => seen.devices[a] - seen.devices[b]);
		for (let i = 0; i < length(all) - MAX; i++)
			delete seen.devices[all[i]];
	}
};

export function due(looked_at, up) {
	return looked_at == null || up - looked_at >= EVERY;
};

export function heard(tables, answers) {
	const out = {};
	for (let fdb in tables)
		for (let entry in learned(fdb))
			out[entry.mac] = true;
	for (let answer in answers)
		for (let mac in answer?.clients ?? {})
			out[lc(mac)] = true;
	return keys(out);
};

export function ages(path, up) {
	const out = {};
	for (let mac, t in load(path, up).devices)
		out[mac] = up - t;
	return out;
};
