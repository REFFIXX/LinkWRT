// Automatic undo: before a save that can lock a person out, the page asks
// for a copy of the settings files that it changes. If no page confirms in
// time that the router still answers, the copies go back. The copy is on
// the router's storage, so pulling the plug undoes the change too.
'use strict';

import { access, basename, chmod, dirname, mkdir, open, readfile, rename, unlink, lsdir, rmdir, writefile } from 'fs';

const PARENT = '/etc/milkflint';
const DIR = PARENT + '/undo';
const STATE = DIR + '/state.json';
export const UNDONE = '/tmp/milkflint-undone.json';
export const NAME = /^[A-Za-z0-9_-]{1,40}$/s;

function uptime() {
	return int(+(split(readfile('/proc/uptime') ?? '0', ' ')[0]));
}

function release() {
	return match(readfile('/etc/openwrt_release') ?? '', /DISTRIB_REVISION='([^']*)'/)?.[1] ?? '';
}

function boot() {
	return trim(readfile('/proc/sys/kernel/random/boot_id') ?? '');
}

// The file is complete or it is not there, also after a power cut. That can
// leave the new file under its first name, so uci must not see it as a config.
function put(path, text) {
	const tmp = `${dirname(path)}/.${basename(path)}.undo-new`;
	const f = open(tmp, 'w', 0o600);
	if (!f)
		return false;
	const all = f.write(text) == length(text);
	if (f.close() != true || !all || system([ 'fsync', tmp ]) != 0 || !rename(tmp, path)) {
		unlink(tmp);
		return false;
	}
	return true;
}

export function load() {
	try {
		const s = json(readfile(STATE) ?? 'null');
		return type(s) == 'object' && type(s.configs) == 'array' ? s : null;
	}
	catch (e) {
		return null;
	}
};

// Seconds until the change is undone, or null if none waits.
export function left(snapshot) {
	const s = snapshot ?? load();
	return s && s.boot == boot() ? max(0, s.until - uptime()) : null;
};

export function clear() {
	unlink(STATE);
	for (let name in lsdir(DIR) ?? [])
		unlink(`${DIR}/${name}`);
	rmdir(DIR);
};

// trial: a person tries the change, so only they can keep it, not a page that still answers
export function arm(configs, seconds, trial) {
	clear();
	mkdir(PARENT, 0o700);
	if (!access(DIR) && !mkdir(DIR, 0o700))
		return null;
	chmod(DIR, 0o700);
	const missing = [];
	for (let name in configs) {
		const text = readfile(`/etc/config/${name}`);
		if (text == null) {
			const entries = lsdir('/etc/config');
			if (entries != null && index(entries, name) < 0) {
				push(missing, name);
				continue;
			}
		}
		if (text == null || !put(`${DIR}/${name}`, text)) {
			clear();
			return null;
		}
	}
	// a new change: word of an older one that went back is out of date
	unlink(UNDONE);
	const id = trim(readfile('/proc/sys/kernel/random/uuid') ?? '');
	if (id == '') {
		clear();
		return null;
	}
	// last: without this file there is nothing to undo
	if (!put(STATE, sprintf('%J', { id, configs, missing, trial: trial === true, until: uptime() + seconds, boot: boot(), release: release() }))) {
		clear();
		return null;
	}
	// fsync keeps the files, and this their new names
	system([ 'sync' ]);
	return id;
};

// The command can fail before the timer has even started.
export function start_timer(id) {
	return system([ 'start-stop-daemon', '-S', '-b', '-x', '/usr/libexec/milkflint/undo-timer', '--', id ]) == 0;
};

// Back now, and not at the end of the time: the timer sees it within a second.
export function hurry(expected) {
	const s = load();
	return s != null && s.trial === true && s.id === expected && put(STATE, sprintf('%J', { ...s, until: 0 }));
};

// The old files back; the names of those that differed.
export function undo(expected) {
	const s = load();
	if (!s || (expected != null && s.id !== expected))
		return [];
	const back = [];
	for (let name in s.configs) {
		if (!match(name, NAME))
			continue;
		if (index(s.missing ?? [], name) >= 0) {
			if (unlink('/etc/config/' + name))
				push(back, name);
			continue;
		}
		const text = readfile(DIR + '/' + name);
		if (text == null || text === readfile(`/etc/config/${name}`))
			continue;
		if (put(`/etc/config/${name}`, text))
			push(back, name);
	}
	system([ 'sync' ]);
	clear();
	if (length(back))
		put(UNDONE, sprintf('%J', { at: time(), configs: back, trial: s.trial === true }));
	return back;
};

// Tell the services. reload_config only looks at what is different from its
// last run, and a change that a service was reloaded for directly is not in
// that: without this the old settings are back and nothing uses them.
export function apply(configs) {
	const MD5 = '/var/run/config.md5';
	const path = (name) => `/var/run/config.check/${name}`;
	const other = filter(split(readfile(MD5) ?? '', '\n'), (l) => l != '' && !length(filter(configs, (c) => substr(l, 34) == path(c))));
	writefile(MD5, join('', map([ ...other, ...map(configs, (c) => `00000000000000000000000000000000  ${path(c)}`) ], (l) => l + '\n')));
	system('/sbin/reload_config >/dev/null 2>&1');
};

// At boot: the plug was pulled before anyone confirmed. An upgrade in that
// time brings settings of its own, so then the copy is only thrown away.
export function after_boot() {
	for (let name in lsdir('/etc/config') ?? [])
		if (match(name, /\.undo-new$/))
			unlink(`/etc/config/${name}`);
	const s = load();
	if (!s || s.release != release()) {
		clear();
		return [];
	}
	return undo(s.id);
};
