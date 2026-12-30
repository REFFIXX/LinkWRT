// Safe native apk package manager (ui feature "packages"): lists installed
// packages with LinkWRT-pinned core builds locked, searches configured
// indexes, refreshes indexes, and installs/removes non-core packages while
// blocking mismatched snapshot kmod-* installs and protecting runtime deps.
'use strict';

import { access, popen, readfile, stat, unlink, writefile } from 'fs';
import { statvfs } from '/usr/libexec/milkflint/disk-space.uc';
import { cursor } from 'uci';
import * as kept from '/usr/libexec/milkflint/packages-keep.uc';

const DB = '/lib/apk/db/installed';
const WORLD = '/etc/apk/world';
const MAX_OUTPUT = 8000;
const MAX_RESULTS = 80;
// The page uploads a package here.
const UPLOAD = '/tmp/milkflint-package.apk';

// Packages essential to the router/UI/SSH/LCD that must never be removed or
// overwritten from public snapshot feeds via this UI.
const PROTECTED = {
	'airoha-en8811h-firmware': true,
	'kmod-mt7990-firmware': true,
	'kmod-phy-airoha-en8811h': true,
	'base-files': true,
	'busybox': true,
	'ca-bundle': true,
	'dropbear': true,
	'firewall4': true,
	'kernel': true,
	'libc': true,
	'libgcc1': true,
	'luci-base': true,
	'milkflint-ui': true,
	'mkf2fs': true,
	'mt7981-2p5g-phy-firmware': true,
	'mt7981-wo-firmware': true,
	'mt7986-wo-firmware': true,
	'mt7987-2p5g-phy-firmware': true,
	'netifd': true,
	'nftables': true,
	'openwrt-keyring': true,
	'procd': true,
	'rpcd': true,
	'rpcd-mod-iwinfo': true,
	'rpcd-mod-ucode': true,
	'ubus': true,
	'uci': true,
	'ucode': true,
	'ucode-mod-fs': true,
	'ucode-mod-nl80211': true,
	'ucode-mod-resolv': true,
	'ucode-mod-socket': true,
	'ucode-mod-uci': true,
	'uhttpd': true,
	'uhttpd-mod-ubus': true,
	'uhttpd-mod-ucode': true,
	'wpad-mbedtls': true,
};

// Part of this firmware. On someone's own OpenWrt they are the owner's.
const OF_FIRMWARE = {
	'adguardhome': true,
	'banip': true,
	'burrow': true,
	'burrow-airvpn': true,
	'burrow-ivpn': true,
	'burrow-mullvad': true,
	'burrow-nord': true,
	'burrow-proton': true,
	'burrow-wireguard': true,
	'curl': true,
	'dnsproxy': true,
	'e2fsprogs': true,
	'ethtool': true,
	'f2fsck': true,
	'glinet-panel-ui': true,
	'luci-app-burrow': true,
	'luci-app-log-viewer': true,
	'luci-theme-footstrap': true,
	'mesh11sd': true,
	'milkflint-bcrypt': true,
	'milkflint4-lcd-control': true,
	'mkf2fs': true,
	'usteer': true,
	'wireguard-tools': true,
};
const ADDON = access('/usr/share/milkflint/addon') == true;

// What a page of LinkUI can install by itself, on someone's own OpenWrt: nothing else can be asked
// for this way. `mb`: the room it takes. `off`: its service starts with the install, but its page
// has a switch, so it waits for that.
// the same choices as in our firmware: without them its flood limits count for the whole home
const BANIP_THEN = '/usr/libexec/milkflint/banip-defaults';
// Issue 151: mwan3's own config sends IPv6 through "balanced" with the IPv6 lines off, and refuses what
// a policy has no line for: with Multi-WAN on, IPv6 stopped for the whole home. Only while it is new.
const MWAN3_THEN = "[ -n \"$(uci -q get mwan3.balanced.last_resort)\" ] || { uci set mwan3.balanced.last_resort=default && uci commit mwan3; }";
const NEED = {
	'adguardhome': { packages: [ 'adguardhome' ], mb: 40, off: 'adguardhome' },
	'banip': { packages: [ 'banip' ], mb: 3, off: 'banip', then: BANIP_THEN },
	'data-statistics': { packages: [ 'nlbwmon' ], mb: 2 },
	'dynamic-dns': { packages: [ 'ddns-scripts', 'ddns-scripts-cloudflare', 'ddns-scripts-noip' ], mb: 2 },
	'zram': { packages: [ 'zram-swap' ], mb: 1 },
	'dns': { packages: [ 'dnsproxy' ], mb: 14, off: 'dnsproxy' },
	'iphone': { packages: [ 'kmod-usb-net-ipheth', 'usbmuxd' ], mb: 10 },
	'mwan3': { packages: [ 'mwan3' ], mb: 2, off: 'mwan3', then: MWAN3_THEN },
	'speed-limit': { packages: [ 'kmod-sched-flower', 'kmod-sched-act-police', 'tc-tiny' ], mb: 1 },
	'sqm': { packages: [ 'sqm-scripts' ], mb: 2 },
	'tailscale': { packages: [ 'tailscale' ], mb: 40, off: 'tailscale' },
	'upnp': { packages: [ 'miniupnpd-nftables' ], mb: 2, off: 'miniupnpd' },
	'wireguard': { packages: [ 'kmod-wireguard', 'wireguard-tools' ], mb: 2 },
};
const NEED_STATE = '/tmp/milkflint-need';

function need_busy() {
	const pid = trim(readfile(NEED_STATE + '.pid') ?? '');
	return match(pid, /^[0-9]+$/s) != null && stat(`/proc/${pid}`) != null;
}

function need_status() {
	const busy = need_busy();
	const said = busy ? '' : trim(readfile(NEED_STATE) ?? '');
	return { busy, page: trim(readfile(NEED_STATE + '.page') ?? ''), ok: said == 'ok', error: said == 'ok' ? '' : said };
}

function is_protected(name) {
	return !!PROTECTED[name] || (!ADDON && (!!OF_FIRMWARE[name] || match(name, /-wo-firmware$/) != null));
}

function sh_quote(s) {
	return "'" + replace(s, "'", "'\\''") + "'";
}

// Reject leading '-' so apk never interprets package names as CLI options.
function valid_pkg(name) {
	return type(name) == 'string' && match(name, /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/s) != null;
}

function is_kmod(name) {
	return index(name, 'kmod-') == 0;
}

function read_pins() {
	const pins = {};
	for (let line in split(readfile(WORLD) ?? '', '\n')) {
		const t = trim(line);
		if (t == '' || substr(t, 0, 1) == '!')
			continue;
		const m = match(t, /^([A-Za-z0-9][A-Za-z0-9._+-]*)(@[A-Za-z0-9._-]+)?([=<>~]+)(.+)$/s);
		// name><Q1...: installed from a file, which holds nothing back
		if (m && m[3] != '><')
			pins[m[1]] = m[3] + m[4];
	}
	return pins;
}

function read_installed() {
	const pins = read_pins();
	const out = [];
	const text = readfile(DB) ?? '';
	let cur = {};
	const flush = () => {
		if (cur.name && cur.version) {
			const pinned = pins[cur.name] != null;
			out[length(out)] = {
				name: cur.name,
				version: cur.version,
				description: cur.description ?? '',
				size: match(cur.size ?? '', /^[0-9]+$/s) ? +cur.size : 0,
				pinned,
				locked: pinned || is_protected(cur.name) || is_kmod(cur.name),
				is_kmod: is_kmod(cur.name)
			};
		}
		cur = {};
	};
	for (let line in split(text, '\n')) {
		if (line == '') {
			flush();
			continue;
		}
		const k = substr(line, 0, 2);
		const v = substr(line, 2);
		if (k == 'P:') cur.name = v;
		else if (k == 'V:') cur.version = v;
		else if (k == 'T:') cur.description = v;
		else if (k == 'I:') cur.size = v;
	}
	flush();
	return sort(out, (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

function run_apk(cmd, timeout_s, from_head) {
	const limit = timeout_s ?? 60;
	const wrapped = `( exec ${cmd} 2>&1 ) & p=$!; ( s=""; trap 'kill $s 2>/dev/null; wait $s 2>/dev/null; exit 0' TERM; sleep ${limit} & s=$!; wait $s || exit 0; kill -TERM $p 2>/dev/null; sleep 1 & s=$!; wait $s || exit 0; kill -KILL $p 2>/dev/null ) >/dev/null 2>&1 & w=$!; wait $p; rc=$?; kill -TERM $w 2>/dev/null; wait $w 2>/dev/null; exit $rc`;
	const p = popen(wrapped, 'r');
	if (!p)
		return { ok: false, output: 'Could not run apk.', truncated: false };
	const raw = p.read('all') ?? '';
	const rc = p.close();
	if (rc == 143 || rc == 137)
		return { ok: false, output: 'Timed out waiting for apk. Check internet connectivity or retry.', truncated: false };
	const truncated = length(raw) > MAX_OUTPUT;
	return {
		ok: rc == 0,
		truncated,
		output: truncated ? (from_head ? substr(raw, 0, MAX_OUTPUT) : substr(raw, -MAX_OUTPUT)) : trim(raw)
	};
}

function search_packages(query) {
	const q = trim(query ?? '');
	if (type(q) != 'string' || !match(q, /^[A-Za-z0-9][A-Za-z0-9._+-]{1,47}$/s))
		return { error: 'Enter 2–48 letters, digits, dots, underscores, plus, or dashes (starting with a letter or digit).', results: [] };
	const installed = {};
	for (let p in read_installed())
		installed[p.name] = p;
	const r = run_apk(`apk --timeout 15 search -v -d -- ${sh_quote(q)}`, 20, true);
	if (!r.ok && r.output == '')
		return { error: 'Could not search packages.', results: [] };
	const out = [];
	const seen = {};
	for (let line in split(r.output ?? '', '\n')) {
		const t = trim(line);
		if (t == '')
			continue;
		// Typical apk search -v -d output: "tcpdump-4.99.5-r1 - Network monitoring..."
		const m = match(t, /^([A-Za-z0-9][A-Za-z0-9._+-]*)-([0-9][A-Za-z0-9._~+-]*)[ \t]+-[ \t]+(.*)$/s);
		if (!m)
			continue;
		const name = m[1];
		const version = m[2];
		const description = m[3];
		if (!valid_pkg(name) || seen[name])
			continue;
		seen[name] = true;
		const inst = installed[name];
		push(out, {
			name,
			version,
			description,
			installed: inst != null,
			locked: inst?.locked == true || is_protected(name) || is_kmod(name),
			is_kmod: is_kmod(name)
		});
		if (length(out) >= MAX_RESULTS)
			break;
	}
	return { results: sort(out, (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0) };
}

function install_file() {
	const size = stat(UPLOAD)?.size;
	if (!size)
		return { ok: false, output: 'The file did not arrive. Try again.' };
	if (size > kept.MAX_FILE)
		return { ok: false, output: 'That file is too big for a package.' };
	const file = kept.read_file(UPLOAD);
	if (!file)
		return { ok: false, output: 'This is not a package for this router. It needs an .apk file for OpenWrt 25.12 or later; an .ipk file is for older versions.' };
	if (is_kmod(file.name))
		return { ok: false, output: 'Blocked: a kernel module only works with the firmware it was made for.' };
	if (is_protected(file.name) || read_pins()[file.name] != null)
		return { ok: false, output: `Blocked: ${file.name} is part of the firmware.` };
	const r = run_apk(`apk --timeout 15 add --allow-untrusted -- ${UPLOAD}`, 180);
	if (!r.ok)
		return { ...r, name: file.name };
	const print = file.hashes ?? kept.print_in_world(file.name);
	return { ...r, name: file.name, version: file.version, copy: print != null && kept.has_room(size) && kept.keep_copy(file.name, print, UPLOAD) };
}

// What an upgrade does with the packages someone added.
function restore_status(error) {
	return {
		...(error ? { error } : {}),
		enabled: cursor().get('milkflint', 'packages', 'restore') != '0',
		added: map(kept.added(), (p) => ({ name: p.name, file: p.file, copy: p.print != null })),
		pending: kept.pending(),
		failed: kept.failed()
	};
}

return {
	'milkflint.packages': {
		restore_status: {
			call: function() { return restore_status(); }
		},
		set_restore: {
			args: { enabled: true },
			call: function(req) {
				const uci = cursor();
				const kind = uci.get('milkflint', 'packages');
				const value = req.args.enabled === false ? '0' : '1';
				if ((kind == null ? !uci.set('milkflint', 'packages', 'packages') : kind != 'packages') ||
				    !uci.set('milkflint', 'packages', 'restore', value) || !uci.commit('milkflint'))
					return restore_status('save');
				return restore_status();
			}
		},
		// Dismiss errors without changing the pending list or stopping its worker.
		restore: {
			args: { again: true },
			call: function(req) {
				if (req.args.again === false)
					return restore_status(kept.dismiss() ? null : 'save');
				if (!kept.retry())
					return restore_status('save');
				if (length(kept.pending()) && system('/etc/init.d/milkflint-packages start >/dev/null 2>&1') != 0)
					return restore_status('start');
				return restore_status();
			}
		},
		list: {
			call: function() {
				const pkgs = read_installed();
				return { packages: pkgs };
			}
		},
		search: {
			args: { query: '' },
			call: function(req) {
				return search_packages(req.args.query);
			}
		},
		update: {
			call: function() {
				return run_apk('apk --timeout 15 update', 60);
			}
		},
		install: {
			args: { name: '' },
			call: function(req) {
				const name = req.args.name;
				if (!valid_pkg(name))
					return { ok: false, output: 'Invalid package name.' };
				if (is_kmod(name))
					return {
						ok: false,
						output: 'Blocked: snapshot kmod-* kernel modules do not match the kernel of this router.'
					};
				if (is_protected(name))
					return {
						ok: false,
						output: `Blocked: ${name} is a core protected package managed by the firmware image.`
					};
				const pins = read_pins();
				if (pins[name] != null)
					return {
						ok: false,
						output: `${name} is pinned to LinkWRT’s built-in version (${pins[name]}).`
					};
				return run_apk(`apk --timeout 15 add -- ${sh_quote(name)}`, 60);
			}
		},
		need_status: {
			call: need_status
		},
		// for a page that can't tell by itself if its packages are there
		need_there: {
			args: { page: '' },
			call: function(req) {
				const page = req.args.page;
				const what = type(page) == 'string' && exists(NEED, page) ? NEED[page] : null;
				return { there: what != null && !length(filter(what.packages, (name) => !access(`/lib/apk/packages/${name}.list`))) };
			}
		},
		need: {
			args: { page: '' },
			call: function(req) {
				const page = req.args.page;
				const what = type(page) == 'string' && exists(NEED, page) ? NEED[page] : null;
				if (!ADDON || !what)
					return { ...need_status(), error: 'This page has nothing to install.' };
				if (need_busy())
					return { ...need_status(), error: 'Another package is being installed. Wait for it to finish.' };
				const fs = statvfs('/etc');
				const room = fs ? int(fs.bavail * fs.frsize / 1048576) : 0;
				if (room < what.mb)
					return { ...need_status(), error: `There is ${room} MB free on the router, and this needs about ${what.mb} MB.` };
				unlink(NEED_STATE);
				writefile(NEED_STATE + '.page', page);
				// also after a failure: the program itself can be there already, and it must not run by itself
				const off = what.off ? `; r=$?; /usr/libexec/milkflint/service-off ${what.off}; [ $r = 0 ]` : '';
				const then = (what.then ? ` && { ${what.then} >/dev/null 2>&1; true; }` : '');
				const log = NEED_STATE + '.log';
				// the internet can be away for a moment, for example after a save of a network page: three tries
				// `add` gets a list that is missing or old by itself, so only another try gets them all anew. A
				// source of the owner that is gone holds up each step for the whole timeout.
				const add = `[ $r = 0 ] || apk --timeout 15 --wait 60 update >${log} 2>&1; apk --timeout 15 --wait 60 add ${join(' ', what.packages)} >${log} 2>&1`;
				const away = `grep -qE 'wget: exited|unexpected end of file|temporary error|no such package' ${log}`;
				const tries = `r=0; for wait in 10 20 0; do ${add}; r=$?; [ $r = 0 ] && break; ${away} || break; sleep $wait; done; [ $r = 0 ]`;
				const failed = `{ ! ${away} || echo 'Your router could not download the packages from OpenWrt. Check that its internet works, then try again.'; tail -c 700 ${log}; } >${NEED_STATE}`;
				system(`(if ${tries}${off}${then}; then echo ok >${NEED_STATE}; else ${failed}; fi; rm -f ${log}) </dev/null >/dev/null 2>&1 & echo $! > ${NEED_STATE}.pid`);
				return need_status();
			}
		},
		// the file that the page has uploaded
		install_file: {
			call: function() {
				const r = install_file();
				unlink(UPLOAD);
				return r;
			}
		},
		remove: {
			args: { name: '' },
			call: function(req) {
				const name = req.args.name;
				if (!valid_pkg(name))
					return { ok: false, output: 'Invalid package name.' };
				if (is_protected(name) || is_kmod(name))
					return {
						ok: false,
						output: `Blocked: ${name} is protected because the router depends on it.`
					};
				const pins = read_pins();
				if (pins[name] != null)
					return {
						ok: false,
						output: `${name} is pinned to LinkWRT’s built-in build and cannot be removed here.`
					};
				const r = run_apk(`apk del -- ${sh_quote(name)}`, 60);
				if (r.ok)
					kept.clean();
				return r;
			}
		}
	}
};
