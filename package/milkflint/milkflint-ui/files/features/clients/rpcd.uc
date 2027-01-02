// rpcd plugin for All devices: first-seen / last-seen per MAC, kept in one
// small JSON file that an upgrade and a backup keep (the package's conffiles).
// `sync` refreshes last-seen for devices that are online now, records first-seen
// the first time a MAC appears, and forgets anyone not seen for 30 days.
// `forget` hides offline devices until they connect again. The router can still
// have a lease or a neighbour entry for them, so the mark has to be kept here.
// `ports` has the port of each wired device, and the speed of that link.
// `names` has the names and addresses that lan-names found, in access point mode.
'use strict';

import { access, basename, glob, mkdir, readfile, rename, stat, writefile } from 'fs';
import { connect } from 'ubus';
import { cursor } from 'uci';
import { is_ap, look } from '/usr/libexec/milkflint/lan-names.uc';
import { is_ethernet, wake } from '/usr/libexec/milkflint/wake.uc';

const DIR = '/etc/milkflint';
const FILE = `${DIR}/devices.json`;
const RETAIN = 30 * 24 * 3600;
const MAX_DEVICES = 512;
const MAX_BYTES = 65536;

const read_json = (path) => {
	try {
		return json(readfile(path) ?? 'null');
	}
	catch (e) {
		return null;
	}
};

const mac_ok = (v) => type(v) == 'string' && match(lc(v), /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/s) != null;

function load_store() {
	const data = read_json(FILE);
	const raw = (type(data) == 'object' && type(data.devices) == 'object') ? data.devices : {};
	const out = {};
	for (let mac in raw) {
		if (!mac_ok(mac))
			continue;
		const e = raw[mac];
		if (type(e) != 'object' || type(e.first_seen) != 'int' || type(e.last_seen) != 'int')
			continue;
		if (e.first_seen <= 0 || e.last_seen <= 0 || e.last_seen < e.first_seen)
			continue;
		out[lc(mac)] = { first_seen: e.first_seen, last_seen: e.last_seen, ...(e.hidden == true ? { hidden: true } : {}) };
	}
	return out;
}

function save_store(devices) {
	const text = sprintf('%J', { devices });
	if (length(text) > MAX_BYTES)
		return { error: 'size' };
	mkdir(DIR, 0o700);
	if (!writefile(`${FILE}.tmp`, text) || system([ 'fsync', `${FILE}.tmp` ]) != 0 || !rename(`${FILE}.tmp`, FILE))
		return { error: 'write' };
	return null;
}

function list_of(devices) {
	const out = [];
	for (let mac in devices)
		push(out, { mac, first_seen: devices[mac].first_seen, last_seen: devices[mac].last_seen, hidden: devices[mac].hidden == true });
	return out;
}

function sync(req) {
	const now = time();
	const seen = req.args?.seen;
	if (type(seen) != 'array' || length(seen) > MAX_DEVICES)
		return { error: 'seen' };
	const devices = load_store();
	let dirty = false;
	for (let mac in seen) {
		if (!mac_ok(mac))
			return { error: 'mac' };
		const key = lc(mac);
		const held = devices[key];
		if (held == null) {
			devices[key] = { first_seen: now, last_seen: now };
			dirty = true;
		}
		else if (held.hidden || now - held.last_seen >= 60) {
			devices[key] = { first_seen: held.first_seen, last_seen: now };
			dirty = true;
		}
	}
	const kept = {};
	for (let mac in devices) {
		if (now - devices[mac].last_seen <= RETAIN)
			kept[mac] = devices[mac];
		else
			dirty = true;
	}
	if (length(keys(kept)) > MAX_DEVICES)
		return { error: 'size' };
	if (dirty) {
		const err = save_store(kept);
		if (err != null)
			return err;
	}
	return { now, retain: RETAIN, devices: list_of(kept) };
}

function forget(req) {
	const now = time();
	const macs = req.args?.macs;
	if (type(macs) != 'array' || length(macs) > MAX_DEVICES)
		return { ok: false, error: 'macs' };
	const devices = load_store();
	for (let mac in macs) {
		if (!mac_ok(mac))
			return { ok: false, error: 'mac' };
		const held = devices[lc(mac)] ?? { first_seen: now, last_seen: now };
		devices[lc(mac)] = { ...held, hidden: true };
	}
	if (length(keys(devices)) > MAX_DEVICES)
		return { ok: false, error: 'size' };
	const err = save_store(devices);
	return err != null ? { ok: false, ...err } : { ok: true };
}

function get() {
	const now = time();
	const devices = load_store();
	const kept = {};
	let changed = false;
	for (let mac in devices) {
		if (now - devices[mac].last_seen <= RETAIN)
			kept[mac] = devices[mac];
		else
			changed = true;
	}
	if (changed || (access(FILE) && length(keys(kept)) != length(keys(devices)))) {
		const err = save_store(kept);
		if (err != null)
			return err;
	}
	return { now, retain: RETAIN, devices: list_of(kept) };
}

// Where the bridges learned each wired device. Behind a switch, it is the link to
// that switch. An older switch chip has one port for all of them, which says
// nothing about a device, so there is no answer then.
function ports() {
	const out = {};
	if (access('/sbin/swconfig'))
		return { devices: out };
	for (let dir in glob('/sys/class/net/[!.]*/brif')) {
		const at = {};
		for (let port in glob(`${dir}/[!.]*`)) {
			const name = basename(port);
			const dev = `/sys/class/net/${name}`;
			// Wi-Fi has its own speed, and tunnels and mesh links have none
			if (access(`${dev}/phy80211`) || (+trim(readfile(`${dev}/speed`) ?? '') || 0) <= 0)
				continue;
			at[hex(trim(readfile(`${port}/port_no`) ?? '0x0'))] = { port: name, speed: +trim(readfile(`${dev}/speed`)) };
		}
		// struct __fdb_entry, 16 bytes: the address, the port, whether it is our own, the age, and the rest of the port
		const fdb = readfile(replace(dir, /brif$/s, 'brforward')) ?? '';
		for (let i = 0; i + 16 <= length(fdb); i += 16) {
			const link = at[ord(fdb, i + 6) + 256 * ord(fdb, i + 12)];
			if (link && !ord(fdb, i + 7))
				out[sprintf('%02x:%02x:%02x:%02x:%02x:%02x', ord(fdb, i), ord(fdb, i + 1), ord(fdb, i + 2), ord(fdb, i + 3), ord(fdb, i + 4), ord(fdb, i + 5))] = link;
		}
	}
	return { devices: out };
}

function names() {
	const ap = is_ap();
	return { ap, hosts: look(ap) };
}

return {
	'milkflint.devices': {
		names: { call: names },
		wake: {
			args: { mac: '' },
			call: function(req) {
				const bus = connect();
				const interfaces = bus?.call('network.interface', 'dump', {})?.interface;
				bus?.disconnect();
				return wake(req.args.mac, cursor(), interfaces, is_ethernet);
			}
		},
		ports: { call: ports },
		get: { call: get },
		sync: { args: { seen: [] }, call: sync },
		forget: { args: { macs: [] }, call: forget }
	}
};
