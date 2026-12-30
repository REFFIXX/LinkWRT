// Opt-in native LuCI. Off by default: /www/cgi-bin/luci stays the LinkWRT
// redirect. With uhttpd-mod-ucode, ucode_prefix wins over that CGI while
// LuCI access is on, and removing it restores the redirect. Supports an
// optional auto-off maintenance timer (milkflint.luci.until) enforced in the
// background and discovers installed third-party LuCI apps from
// /usr/share/luci/menu.d/*.json.
'use strict';

import { lsdir, readfile, unlink } from 'fs';
import { cursor } from 'uci';
import { status, set_access } from '/usr/libexec/milkflint/luci-access.uc';

const MENU_DIR = '/usr/share/luci/menu.d';
const MAX_MINUTES = 10080;
const LANG_WORKER = '/usr/libexec/milkflint/luci-language';
const LANG_CODES = split('auto en ar bg bn ca cs da de el es fa fi fil fr ga he hi hu it ja ka ko lt lv ms nl no pl pt pt-br ro ru sk sv ta tr uk vi zh-cn zh-tw', ' ');
const LANG_PID = '/var/run/milkflint-luci-language.pid';
const LANG_OUT = '/tmp/milkflint-luci-language.log';

// Core LuCI menus handled natively by LinkWRT (hidden from the third-party app launcher).
const CORE_MENUS = {
	'luci-base.json': true,
	'luci-mod-status.json': true,
	'luci-mod-system.json': true,
	'luci-mod-network.json': true,
	'luci-mod-admin-full.json': true,
	'luci-theme-footstrap.json': true,
	'luci-app-firewall.json': true,
	'luci-app-opkg.json': true,
	'luci-app-package-manager.json': true,
	'luci-app-ddns.json': true,
	'luci-app-burrow.json': true,
	'luci-app-log-viewer.json': true,
	'luci-app-attendedsysupgrade.json': true,
};

function update(on, until, start) {
	const ok = set_access(on, until, null, start);
	const next = status();
	if (!ok)
		next.error = 'Could not update LuCI access. Check the current settings.';
	return next;
}

function discover_apps() {
	const out = [];
	const seen = {};
	for (let name in sort(lsdir(MENU_DIR) ?? [])) {
		if (!match(name, /\.json$/) || CORE_MENUS[name])
			continue;
		const raw = readfile(`${MENU_DIR}/${name}`);
		if (!raw)
			continue;
		let data = null;
		try {
			data = json(raw);
		}
		catch (e) {
			continue;
		}
		if (type(data) != 'object')
			continue;
		let best = null;
		let best_score = -1;
		for (let path, entry in data) {
			if (type(path) != 'string' || !match(path, /^admin\/[A-Za-z0-9_\/-]+$/s))
				continue;
			if (type(entry) != 'object' || type(entry.title) != 'string' || entry.title == '')
				continue;
			const depth = length(split(path, '/'));
			// Prefer leaf entries with an explicit action and depth >= 3 over
			// shared parent stubs like "admin/services".
			const score = (entry.action != null ? 10 : 0) + (depth >= 3 ? 5 : 0) - depth * 0.1;
			if (score > best_score) {
				best_score = score;
				best = {
					id: replace(name, /\.json$/, ''),
					title: entry.title,
					path,
					file: name
				};
			}
		}
		if (best != null && !seen[best.path]) {
			seen[best.path] = true;
			push(out, best);
		}
	}
	return sort(out, (a, b) => a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
}

// LuCI's language, and whether one is being fetched (bin/luci-language)
function language() {
	const pid = trim(readfile(LANG_PID) ?? '');
	const out = trim(readfile(LANG_OUT) ?? '');
	const args = match(pid, /^[0-9]+$/s) ? split(readfile(`/proc/${pid}/cmdline`) ?? '', chr(0)) : [];
	const busy = args[0] == LANG_WORKER || args[1] == LANG_WORKER;
	return {
		code: replace(cursor().get('luci', 'main', 'lang') ?? 'auto', '_', '-'),
		busy,
		error: busy || out == '' ? '' : substr(out, -400)
	};
}

return {
	'milkflint.luci': {
		status: { call: status },
		enable: {
			args: { minutes: 0 },
			call: function(req) {
				const mins = req.args?.minutes ?? 0;
				if (type(mins) != 'int' || mins < 0 || mins > MAX_MINUTES)
					return { ...status(), error: 'Invalid timer duration.' };
				return update(true, mins > 0 ? time() + mins * 60 : null);
			}
		},
		disable: {
			call: function() {
				return update(false, null);
			}
		},
		set_start: {
			args: { start: '' },
			call: function(req) {
				const start = req.args.start;
				if (status().start == null || !(start in [ 'milkflint', 'luci' ]))
					return { ...status(), error: 'This router has one start page.' };
				return update(false, null, start);
			}
		},
		language: {
			call: language
		},
		set_language: {
			args: { code: '' },
			call: function(req) {
				const code = req.args.code;
				const current = language();
				if (type(code) != 'string' || index(LANG_CODES, code) < 0)
					return { ...current, error: 'Choose a language from the list.' };
				if (current.busy)
					return current;
				unlink(LANG_OUT);
				const rc = system(`${LANG_WORKER} ${code} </dev/null >/dev/null 2>&1 & echo $! > ${LANG_PID}`);
				if (rc != 0)
					return { ...current, error: 'Could not start the language installer.' };
				// The background process may still be starting when this request returns.
				return { ...current, busy: true, error: '' };
			}
		},
		apps: {
			call: function() {
				return { apps: discover_apps() };
			}
		}
	}
};
