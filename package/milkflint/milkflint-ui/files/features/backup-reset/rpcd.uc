// rpcd plugin for the "backup-reset" feature: backup restore, factory reset,
// and lightweight on-router configuration snapshots (/etc/milkflint/snapshots,
// max 5 compressed /etc/config archives, root-only 0700/0600).
'use strict';

import { chmod, lsdir, lstat, mkdir, mkdtemp, popen, readfile, rename, stat, unlink, writefile } from 'fs';
import { own_files, save_own_files } from '/usr/libexec/milkflint/own-files.uc';
import * as packages from '/usr/libexec/milkflint/packages-keep.uc';
import * as undo from '/usr/libexec/milkflint/undo.uc';

const BACKUP = '/tmp/milkflint-restore.tar.gz';
const MAX_BACKUP_SIZE = 33554432;
const SNAP_DIR = '/etc/milkflint/snapshots';
const SNAP_INDEX = `${SNAP_DIR}/index.json`;
const MAX_SNAPSHOTS = 5;

function ensure_snap_dir() {
	mkdir('/etc/milkflint', 0o700);
	chmod('/etc/milkflint', 0o700);
	mkdir(SNAP_DIR, 0o700);
	return lstat(SNAP_DIR)?.type == 'directory' && chmod(SNAP_DIR, 0o700);
}

function read_index() {
	try {
		const raw = readfile(SNAP_INDEX);
		if (raw != null) {
			const parsed = json(raw);
			if (type(parsed) == 'array')
				return parsed;
		}
	}
	catch (e) {
		// Fall through to rebuild from existing archives on disk rather than orphaning them.
	}
	const rebuilt = [];
	for (let name in lsdir(SNAP_DIR) ?? []) {
		const m = match(name, /^([0-9]{10,14}-[a-z0-9]{4})\.tar\.gz$/s);
		if (!m)
			continue;
		const ts = +split(m[1], '-')[0];
		push(rebuilt, { id: m[1], label: 'Recovered snapshot', created: ts > 0 ? ts : 0 });
	}
	return sort(rebuilt, (a, b) => (b.created ?? 0) - (a.created ?? 0));
}

function write_index(items) {
	if (!ensure_snap_dir())
		return false;
	const tmp = `${SNAP_INDEX}.tmp`;
	const data = sprintf('%J', items);
	if (writefile(tmp, data) !== length(data)) {
		unlink(tmp);
		return false;
	}
	if (!chmod(tmp, 0o600) || system([ 'fsync', tmp ]) != 0 || !rename(tmp, SNAP_INDEX)) {
		unlink(tmp);
		return false;
	}
	return true;
}

function safe_id(id) {
	return type(id) == 'string' && match(id, /^[0-9]{10,14}-[a-z0-9]{4}$/s) != null;
}

function snap_path(id) {
	return `${SNAP_DIR}/${id}.tar.gz`;
}

function rand_tag() {
	const hex = readfile('/dev/urandom', 2);
	if (hex && length(hex) == 2)
		return sprintf('%02x%02x', ord(hex, 0), ord(hex, 1));
	return sprintf('%04x', time() & 0xffff);
}

function list_snapshots() {
	const out = [], seen = {};
	for (let s in read_index()) {
		if (type(s) != 'object' || !safe_id(s.id))
			continue;
		const st = lstat(snap_path(s.id));
		if (st?.type != 'file' || seen[s.id])
			continue;
		seen[s.id] = true;
		push(out, { id: s.id, label: type(s.label) == 'string' ? s.label : 'Snapshot', created: type(s.created) == 'int' ? s.created : +split(s.id, '-')[0], size: st.size ?? 0 });
	}
	return out;
}

// what's wrong with an uploaded backup, or null. Read to its end first:
// sysupgrade unpacks straight over the live settings, so a file that was cut
// off would leave half of them changed.
function backup_error(file) {
	if (system(`gzip -t '${file}' > /dev/null 2>&1`) != 0)
		return 'This file is damaged or is not a backup. Nothing was changed.';
	// BusyBox removes some prefixes when listing. Keep the warning it emits.
	const fd = popen(`tar -tzf '${file}' 2>&1`, 'r');
	const names = split(fd?.read('all') ?? '', '\n');
	if (fd?.close() !== 0)
		return 'This file is damaged or is not a backup. Nothing was changed.';
	for (let name in names)
		if (index(name, 'tar: ') == 0 || index(name, '/') == 0 || match(name, /(^|\/)\.\.(\/|$)/))
			return 'The backup contains an unexpected path or could not be listed safely. Nothing was changed.';
	if (!length(filter(names, (n) => match(n, /^(\.?\/)?etc\/config\/[^\/]+$/s) != null)))
		return 'This file is not a router backup: it has no settings in it. Nothing was changed.';
	return null;
}

// Use the same validation before adding a new snapshot to the index and before restoring one.
function snapshot_error(file) {
	const st = lstat(file);
	if (!st || st.type != 'file' || st.size <= 0)
		return { error: 'Snapshot file not found.' };
	if (st.size > MAX_BACKUP_SIZE)
		return { error: 'This snapshot exceeds 32 MB.' };
	const problem = backup_error(file);
	if (problem)
		return { error: problem };

	// Validate archive entry types strictly (regular files and directories only).
	const lfd = popen(`tar -tvzf '${file}' 2>&1`, 'r');
	if (!lfd)
		return { error: 'Could not inspect snapshot archive.' };
	const listing = lfd.read('all') ?? '';
	const lrc = lfd.close();
	if (lrc != 0)
		return { error: trim(listing) || 'Snapshot archive is corrupt.' };
	for (let line in split(listing, '\n')) {
		const t = trim(line);
		if (t == '')
			continue;
		const ftype = substr(t, 0, 1);
		if (ftype != '-' && ftype != 'd')
			return { error: 'Snapshot archive contains unsupported entry types and was rejected.' };
	}

	// Validate archive filenames with tar -tzf so spaces in filenames are preserved.
	const nfd = popen(`tar -tzf '${file}' 2>&1`, 'r');
	if (!nfd)
		return { error: 'Could not list snapshot archive paths.' };
	const names = nfd.read('all') ?? '';
	const nrc = nfd.close();
	if (nrc != 0)
		return { error: trim(names) || 'Snapshot archive is corrupt.' };
	let has_cfg = false;
	for (let line in split(names, '\n')) {
		const e = replace(line, /\r$/, '');
		if (e == '')
			continue;
		if ((e != 'etc/config' && e != 'etc/config/' && index(e, 'etc/config/') != 0) || index(e, '..') >= 0)
			return { error: 'Snapshot archive contains unexpected paths and was rejected.' };
		if (match(e, /^etc\/config\/.+$/s))
			has_cfg = true;
	}
	if (!has_cfg)
		return { error: 'Snapshot archive does not contain any /etc/config files.' };

	return null;
}

function save_snapshot(raw_label) {
	if (!ensure_snap_dir())
		return { error: 'Could not prepare private snapshot storage.' };
	const label = trim(type(raw_label) == 'string' ? raw_label : '');
	if (length(label) > 192)
		return { error: 'Label is too long (max 48 characters).' };
	const now = time();
	const id = `${now}-${rand_tag()}`;
	const target = snap_path(id);
	if (lstat(target))
		return { error: 'Could not create a unique snapshot. Try again.' };
	const tfd = popen(`(umask 077; exec tar -czf '${target}' -C / etc/config) 2>&1`, 'r');
	if (!tfd)
		return { error: 'Could not start tar to create snapshot.' };
	const tout = trim(tfd.read('all') ?? '');
	const rc = tfd.close();
	if (rc != 0) {
		unlink(target);
		return { error: tout != '' ? tout : 'Could not create configuration snapshot.' };
	}
	if (!chmod(target, 0o600) || system([ 'fsync', target ]) != 0) {
		unlink(target);
		return { error: 'Could not save the snapshot. Check the available storage.' };
	}
	const problem = snapshot_error(target);
	if (problem) {
		unlink(target);
		return problem;
	}
	// without an index yet, the list comes from the files: the new one is there already
	const prev = map(filter(list_snapshots(), (s) => s.id != id), (s) => ({ id: s.id, label: s.label, created: s.created }));
	const items = [ { id, label: label != '' ? label : 'Manual checkpoint', created: now }, ...prev ];
	const evicted = [];
	while (length(items) > MAX_SNAPSHOTS)
		push(evicted, pop(items));
	if (!write_index(items)) {
		unlink(target);
		return { error: 'Could not update snapshot index (flash full or read-only).' };
	}
	for (let old in evicted)
		if (old?.id && safe_id(old.id))
			unlink(snap_path(old.id));
	return { ok: true, id, snapshots: list_snapshots() };
}

// Overlays cannot always rename a directory inherited from the image.
// During rollback copy one entry at a time so even a second failure
// leaves the complete original directory available for manual recovery.
function replace_settings(source, rollback) {
	const names = lsdir(source);
	if (!length(names ?? []))
		return false;
	for (let name in names) {
		const dest = '/etc/config/' + name;
		let from = source + '/' + name;
		if (rollback) {
			const scratch = source + '.entry';
			if (system([ 'cp', '-a', from, scratch ]) != 0)
				return false;
			from = scratch;
		}
		if (!rename(from, dest)) {
			if ((lstat(from)?.type != 'directory' && lstat(dest)?.type != 'directory') ||
			    system([ 'rm', '-rf', dest ]) != 0 || !rename(from, dest))
				return false;
		}
	}
	const live = lsdir('/etc/config');
	if (!live)
		return false;
	for (let name in live)
		if (index(names, name) < 0 && system([ 'rm', '-rf', '/etc/config/' + name ]) != 0)
			return false;
	return true;
}

function restore_snapshot(id) {
	if (!safe_id(id))
		return { error: 'Invalid snapshot ID.' };
	const file = snap_path(id);
	const problem = snapshot_error(file);
	if (problem)
		return problem;

	const stage = mkdtemp('/etc/.milkflint-snap-XXXXXX');
	if (!stage)
		return { error: 'Could not prepare space for the snapshot.' };
	const config = stage + '/etc/config';
	const previous = stage + '/previous';
	if (system([ 'tar', '-xzf', file, '-C', stage ]) != 0 || !length(lsdir(config) ?? [])) {
		system([ 'rm', '-rf', stage ]);
		return { error: 'Could not unpack the snapshot. Your settings are unchanged.' };
	}
	// An overlayfs directory from the read-only image cannot always be
	// renamed. Keep a complete backup before touching its contents.
	if (system([ 'cp', '-a', '/etc/config', previous ]) != 0) {
		system([ 'rm', '-rf', stage ]);
		return { error: 'The router needs more free space to restore this snapshot.' };
	}
	system([ 'sync' ]);
	if (!replace_settings(config, false)) {
		if (!replace_settings(previous, true))
			return { error: 'Could not restore all settings. A recovery copy is in ' + previous + '.' };
		system([ 'rm', '-rf', stage ]);
		return { error: 'Could not restore the snapshot. The router kept its previous settings.' };
	}
	system([ 'sync' ]);
	system([ 'rm', '-rf', stage ]);
	// a change that waits for its automatic undo must not come over the restored settings
	undo.clear();
	packages.begin();
	system('(sleep 2; /sbin/reboot) > /dev/null 2>&1 &');
	return { scheduled: true };
}

function delete_snapshot(id) {
	if (!safe_id(id))
		return { error: 'Invalid snapshot ID.' };
	if (!unlink(snap_path(id)))
		return { error: 'The router could not delete this snapshot.' };
	const next = filter(list_snapshots(), (s) => s.id != id);
	if (!write_index(next))
		return { error: 'Snapshot deleted, but the router could not update the list.' };
	return { ok: true, snapshots: next };
}

function restore() {
	const st = stat(BACKUP);
	if (!st || st.size <= 0)
		return { error: 'Choose a configuration backup before restoring.' };
	if (st.size > MAX_BACKUP_SIZE)
		return { error: 'The backup is larger than 32 MB. Choose a smaller configuration backup.' };
	const wrong = backup_error(BACKUP);
	if (wrong != null) {
		unlink(BACKUP);
		return { error: wrong };
	}

	// the list of an earlier backup is not that of this one
	unlink(packages.LIST);
	const fd = popen(`/sbin/sysupgrade -r ${BACKUP} 2>&1`, 'r');
	if (!fd)
		return { error: 'Could not start OpenWrt’s configuration restore command.' };
	const output = fd.read('all');
	const code = fd.close();
	if (code != 0) {
		unlink(BACKUP);
		return { error: trim(output) || 'OpenWrt could not restore this archive.' };
	}

	unlink(BACKUP);
	// a change that waits for its automatic undo must not come over the restored settings
	undo.clear();
	system('(sleep 2; /sbin/reboot) > /dev/null 2>&1 &');
	return { scheduled: true };
}

return {
	'milkflint.maintenance': {
		restore: {
			call: function() {
				return restore();
			}
		},
		factory_reset: {
			call: function() {
				system('(sleep 2; /sbin/firstboot -r -y) > /dev/null 2>&1 &');
				return { scheduled: true };
			}
		},
		own_files: {
			call: function() {
				return { files: own_files() };
			}
		},
		own_files_save: {
			args: { files: [] },
			call: function(req) {
				return save_own_files(req.args.files);
			}
		},
		snapshots: {
			call: function() {
				return { snapshots: list_snapshots() };
			}
		},
		snapshot_save: {
			args: { label: '' },
			call: function(req) {
				return save_snapshot(req.args.label);
			}
		},
		snapshot_restore: {
			args: { id: '' },
			call: function(req) {
				return restore_snapshot(req.args.id);
			}
		},
		snapshot_delete: {
			args: { id: '' },
			call: function(req) {
				return delete_snapshot(req.args.id);
			}
		}
	}
};
