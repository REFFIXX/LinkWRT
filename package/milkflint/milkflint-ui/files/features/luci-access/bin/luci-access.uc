// LuCI access changes and timed expiry share one lock. Keep LinkUI's own
// start-page rules and leave other applications' handlers alone.
'use strict';

import { access, open } from 'fs';
import { cursor } from 'uci';

const PREFIX = '/cgi-bin/luci=/usr/share/ucode/luci/uhttpd.uc';
const CLOSED = '/cgi-bin/luci=/usr/share/milkflint/luci-closed.uc';
const START = '/usr/libexec/milkflint/start-page';
const ADDON = access(START, 'x');
const TIMER = '/etc/init.d/milkflint-luci-access';

function handlers(c) {
	const list = c.get('uhttpd', 'main', 'ucode_prefix');
	return type(list) == 'array' ? list : list ? [list] : [];
}

export function status() {
	const c = cursor();
	const now = time();
	const enabled = c.get('milkflint', 'luci', 'access') == '1';
	const raw = c.get('milkflint', 'luci', 'until');
	const until = !enabled || raw == null || raw == '' ? null :
		match(raw, /^[0-9]+$/s) ? int(raw, 10) : 0;
	const start = !ADDON ? null : c.get('milkflint', 'luci', 'start') == 'luci' ? 'luci' : 'milkflint';
	const list = handlers(c);
	const prefix = ADDON ? index(list, CLOSED) < 0 : index(list, PREFIX) >= 0;
	return { enabled, prefix, until, now, start, expired: until != null && until <= now };
};

function restart() {
	// Allow the current request to return before restarting the web server.
	return system('(sleep 1; /etc/init.d/uhttpd restart) </dev/null >/dev/null 2>&1 &') == 0;
}

function set_prefix(on) {
	const c = cursor();
	const list = handlers(c);
	if ((index(list, PREFIX) >= 0) == on && (!on || type(c.get('uhttpd', 'main', 'ucode_prefix')) == 'array'))
		return true;

	const next = filter(list, item => item != PREFIX);
	if (on)
		push(next, PREFIX);
	const changed = length(next) ? c.set('uhttpd', 'main', 'ucode_prefix', next)
	                             : c.delete('uhttpd', 'main', 'ucode_prefix');
	if (!changed || !c.commit('uhttpd'))
		return false;
	return restart();
}

function save(on, until, start) {
	const c = cursor();
	if (c.get('milkflint', 'luci') == null && !c.set('milkflint', 'luci', 'luci'))
		return false;
	if (start != null && !c.set('milkflint', 'luci', 'start', start))
		return false;
	if (!c.set('milkflint', 'luci', 'access', on ? '1' : '0'))
		return false;
	if (on && until != null) {
		if (!c.set('milkflint', 'luci', 'until', '' + until))
			return false;
	}
	else if (c.get('milkflint', 'luci', 'until') != null && !c.delete('milkflint', 'luci', 'until'))
		return false;

	return c.commit('milkflint');
}

function arm(on, until) {
	return !on || until == null || system([ TIMER, 'start' ]) == 0;
}

function apply_page(on, start) {
	if (!ADDON)
		return set_prefix(on);

	// LinkUI may leave LuCI available when the installed web server cannot
	// run the redirect. In that case do not report the handler as closed.
	if (system([ START, 'apply' ]) != 0)
		return false;
	const index_page = cursor().get('uhttpd', 'main', 'index_page');
	const first = type(index_page) == 'array' ? index_page[0] : split(index_page ?? '', ' ')[0];
	return (first == 'milkflint.html') == (start == 'milkflint') &&
		status().prefix == (on || start == 'luci') && restart();
}

function change(on, until, expected, start) {
	const before = status();
	if (expected != null && (before.until != expected || !before.expired))
		return true;
	if (start != null && (!ADDON || !(start in [ 'luci', 'milkflint' ])))
		return false;
	const page = start ?? before.start;
	// LinkWRT can close first. LinkUI's helper reads the saved flag.
	if (!on && !ADDON && !set_prefix(false))
		return false;
	if (!save(on, until, start))
		return false;
	if (arm(on, until) && ((!ADDON && !on) || apply_page(on, page))) {
		const next = status();
		if (next.enabled == on && next.until == until && next.start == page &&
		    next.prefix == (on || page == 'luci'))
			return true;
	}

	// Restore the old deadline as well as the old flag. procd might already
	// have replaced its previous worker during a failed extension.
	if (save(before.enabled, before.until, before.start)) {
		arm(before.enabled, before.until);
		apply_page(before.enabled, before.start);
	}
	return false;
}

export function set_access(on, until, expected, start) {
	const lock = open('/var/lock/milkflint-luci.lock', 'a');
	if (!lock)
		return false;
	if (!lock.lock('x')) {
		lock.close();
		return false;
	}
	const ok = change(on, until, expected, start);
	lock.close();
	return ok;
};
