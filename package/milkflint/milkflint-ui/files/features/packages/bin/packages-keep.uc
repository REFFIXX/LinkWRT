// The packages someone added to this router, and what became of them after an
// upgrade. An upgrade replaces the whole system, so the names go along with
// the settings, and packages-restore installs them again.
'use strict';

import { basename, glob, mkdir, popen, readfile, readlink, rename, stat, unlink, writefile } from 'fs';
import { statvfs } from '/usr/libexec/milkflint/disk-space.uc';

const DIR = '/etc/milkflint';
export const LIST = `${DIR}/packages-added`;
export const PENDING = `${DIR}/packages-pending`;
export const FAILED = `${DIR}/packages-failed`;
// Packages that were installed from a file on the page, kept to install them
// again: <name>-<fingerprint>.apk. apk notes the same fingerprint in its world,
// so a copy of another version is not mistaken for this one.
export const COPIES = `${DIR}/packages`;
export const MAX_FILE = 64 * 1024 * 1024;
const COPY = /^([A-Za-z0-9][A-Za-z0-9._+-]*)-([0-9a-f]{40})\.apk$/s;

const TARGET = /^[A-Za-z0-9][A-Za-z0-9._+-]*(@[A-Za-z0-9._-]+)?$/s;
const NAME = /^([A-Za-z0-9][A-Za-z0-9._+-]*)(@[A-Za-z0-9._-]+)?(.*)$/s;

function lines(path) {
	return filter(split(readfile(path) ?? '', '\n'), (l) => l != '');
}

export function copy_path(name, print) {
	return `${COPIES}/${name}-${print}.apk`;
};

// apk's world: name><Q1 and the fingerprint in base64
function print_of(constraint) {
	const m = match(constraint, /^><Q1([A-Za-z0-9+\/=]+)$/s);
	const raw = m ? b64dec(m[1]) : null;
	return raw != null && length(raw) == 20 ? hexenc(raw) : null;
}

function copies(root) {
	const out = [];
	for (let path in glob(`${root ?? ''}${COPIES}/[!.]*.apk`)) {
		const m = match(basename(path), COPY);
		if (m)
			push(out, { name: m[1], print: m[2], path });
	}
	return out;
}

// The fingerprint of the file that a package was installed from
export function print_in_world(name) {
	for (let line in lines('/etc/apk/world')) {
		const m = match(line, NAME);
		if (m?.[1] == name)
			return print_of(m[3]);
	}
	return null;
};

export function names(db) {
	const out = {};
	for (let line in lines(db))
		if (substr(line, 0, 2) == 'P:')
			out[substr(line, 2)] = true;
	return out;
};

// apk's world is what was asked for, without the packages those pulled in.
// What the firmware has is not added. `file` is a package installed from a
// file: apk then writes its checksum (name><Q1...), and no source has it.
// `print` is there when the router keeps a copy of that file.
export function added(root) {
	const shipped = names(`${root ?? ''}/rom/lib/apk/db/installed`);
	const out = [];
	if (!length(shipped))
		return out;
	for (let line in lines(`${root ?? ''}/etc/apk/world`)) {
		const m = match(line, NAME);
		if (m && !shipped[m[1]])
			push(out, { name: m[1], tag: m[2] ?? '', file: index(m[3], '><') == 0, print: null });
		if (m && !shipped[m[1]]) {
			const print = print_of(m[3]);
			if (print && stat(`${root ?? ''}${copy_path(m[1], print)}`))
				out[-1].print = print;
		}
	}
	return out;
};

export function pending() {
	return map(filter(lines(PENDING), (l) => match(l, /^(package|copy) /s)), (l) => split(split(l, ' ')[1], '@')[0]);
};

function failures() {
	const here = names('/lib/apk/db/installed');
	const out = [];
	for (let line in lines(FAILED)) {
		const at = index(line, '\t');
		const target = at < 0 ? line : substr(line, 0, at);
		const name = split(target, '@')[0];
		if (match(target, TARGET) && !here[name])
			push(out, { name, target, reason: at < 0 ? '' : substr(line, at + 1) });
	}
	return out;
};

export function failed() {
	return map(failures(), (p) => ({ name: p.name, reason: p.reason }));
};

function save(path, rows) {
	if (!length(rows)) {
		return stat(path) == null || unlink(path);
	}
	const tmp = `${path}.new`;
	const text = join('\n', rows) + '\n';
	if (writefile(tmp, text) === length(text) && rename(tmp, path))
		return true;
	unlink(tmp);
	return false;
}

// Copies of packages that were removed, or that have a newer copy.
export function clean(root) {
	const wanted = {};
	for (let p in added(root))
		if (p.print)
			wanted[`${p.name} ${p.print}`] = true;
	for (let l in lines(`${root ?? ''}${PENDING}`))
		if (index(l, 'copy ') == 0)
			wanted[substr(l, 5)] = true;
	// can be tried again
	const missing = {};
	for (let l in lines(`${root ?? ''}${FAILED}`))
		missing[split(split(l, '\t')[0], '@')[0]] = true;
	for (let c in copies(root))
		if (!wanted[`${c.name} ${c.print}`] && !missing[c.name])
			unlink(c.path);
};

// A file in the format of apk 2, a tar that the tools of some programs still
// make (Tachyon). apk installs it, but its adbdump does not know it.
function read_older(path) {
	const p = popen(`tar -xzOf '${replace(path, "'", "'\\''")}' .PKGINFO 2>/dev/null | head -c 65536`, 'r');
	const info = {};
	for (let line in split(p?.read('all') ?? '', '\n')) {
		const m = match(line, /^(pkgname|pkgver) = ([^ ]+)$/s);
		if (m)
			info[m[1]] ??= m[2];
	}
	p?.close();
	return { name: info.pkgname, version: info.pkgver };
}

// Name, version and fingerprint of a package file, or null. The first lines
// have them; the list of its files, which can be long, comes after. One in the
// older format has no fingerprint here: apk writes it in its world (print_in_world).
export function read_file(path) {
	const p = popen(`apk adbdump -- '${replace(path, "'", "'\\''")}' 2>/dev/null`, 'r');
	if (!p)
		return null;
	const out = {};
	for (let i = 0; i < 200; i++) {
		const line = p.read('line');
		if (!line || index(line, 'paths:') == 0)
			break;
		const m = match(line, /^  (name|version|hashes): ([^ \n]+)\n?$/s);
		if (m && out[m[1]] == null)
			out[m[1]] = m[2];
	}
	p.close();
	const older = out.name == null;
	const file = older ? read_older(path) : out;
	return match(file.name ?? '', /^[A-Za-z0-9][A-Za-z0-9._+-]*$/s) && (older || match(file.hashes ?? '', /^[0-9a-f]{40}$/s)) ? file : null;
};

// A copy must not fill the storage that the settings are on.
export function has_room(size) {
	const fs = statvfs('/etc');
	return (fs ? fs.bavail * fs.frsize : 0) > size + 8 * 1024 * 1024;
};

// Keeps the file that a package was just installed from.
export function keep_copy(name, print, from) {
	const path = copy_path(name, print);
	mkdir(DIR, 0700);
	mkdir(COPIES, 0700);
	if (system([ 'cp', from, `${path}.new` ]) != 0 || !rename(`${path}.new`, path)) {
		unlink(`${path}.new`);
		return false;
	}
	clean();
	return stat(path) != null;
};

// After an `apk add` somewhere else, by hand or by the installer of a program:
// the files on its command line, of which there is no copy yet. `pid` is apk.
export function keep_from(pid) {
	const missing = {};
	for (let p in added())
		if (p.file && !p.print && index(p.name, 'kmod-') != 0)
			missing[p.name] = true;
	if (!length(missing))
		return [];
	const out = [];
	const cwd = readlink(`/proc/${pid}/cwd`) ?? '/';
	for (let arg in split(readfile(`/proc/${pid}/cmdline`) ?? '', '\0')) {
		if (!match(arg, /\.apk$/s))
			continue;
		const path = substr(arg, 0, 1) == '/' ? arg : `${cwd}/${arg}`;
		const at = stat(path);
		if (at?.type != 'file' || at.size > MAX_FILE || !has_room(at.size))
			continue;
		const file = read_file(path);
		// the copy counts only when apk's world has this very fingerprint
		const print = file && missing[file.name] ? file.hashes ?? print_in_world(file.name) : null;
		if (print && keep_copy(file.name, print, path))
			push(out, file.name);
	}
	return out;
};

// Run by sysupgrade, before an upgrade and for every backup. Returns the files
// that have to go along.
export function keep(root) {
	const at = root ?? '';
	const rows = {};
	for (let p in added(root))
		rows[p.print ? `copy ${p.name} ${p.print}` : p.file ? `file ${p.name}` : `package ${p.name}${p.tag}`] = true;
	// an upgrade before the last one had put everything back
	for (let l in lines(`${at}${PENDING}`))
		rows[l] = true;
	if (length(rows))
		for (let path in glob(`${at}/etc/init.d/[!.]*`)) {
			const name = basename(path);
			// one that came with a package, and was turned off
			if (!stat(`${at}/rom/etc/init.d/${name}`) && !length(glob(`${at}/etc/rc.d/S??${name}`)))
				rows[`off ${name}`] = true;
		}
	clean(root);
	if (!save(`${at}${LIST}`, keys(rows)) || !length(rows))
		return [];
	const files = [ LIST ];
	for (let row in keys(rows)) {
		const m = match(row, /^copy ([^ ]+) ([^ ]+)$/s);
		if (m && stat(`${at}${copy_path(m[1], m[2])}`))
			push(files, copy_path(m[1], m[2]));
	}
	// where the packages came from, and the keys that vouch for it
	for (let path in [ ...glob(`${at}/etc/apk/keys/[!.]*`), ...glob(`${at}/etc/apk/repositories.d/[!.]*.list`) ]) {
		const file = substr(path, length(at));
		if (!stat(`${at}/rom${file}`))
			push(files, file);
	}
	return files;
};

// After an upgrade, or a backup that was put back: the list becomes work to do.
export function begin() {
	return stat(LIST) != null && rename(LIST, PENDING) == true;
};

export function retry() {
	// Never replace a live worker's queue, including the offline copy pass.
	if (stat(PENDING)?.size > 0)
		return true;
	const rows = [];
	const have = copies();
	const manual = [];
	for (let f in failures()) {
		const mine = f.name == f.target ? filter(have, (c) => c.name == f.name)[0] : null;
		if (f.reason == 'kernel' || index(f.name, 'kmod-') == 0 || (f.reason == 'file' && !mine)) {
			push(manual, f.target + '\t' + (index(f.name, 'kmod-') == 0 ? 'kernel' : f.reason));
			continue;
		}
		const row = mine ? `copy ${mine.name} ${mine.print}` : `package ${f.target}`;
		if (index(rows, row) < 0)
			push(rows, row);
	}
	return save(PENDING, rows) && save(FAILED, manual);
};

export function dismiss() {
	if (!save(FAILED, []))
		return false;
	clean();
	return true;
};
