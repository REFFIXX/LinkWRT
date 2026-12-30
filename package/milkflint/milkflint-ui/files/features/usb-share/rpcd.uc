// USB disks, Samba shares, and MiniDLNA. Samba runs while a share is active, and
// milkflint.usb.sharing is then 1. MiniDLNA runs while there is a media library.
// The NFS server is in the image too, but this page does not touch it.
'use strict';

import { cursor } from 'uci';
import { chmod, lsdir, popen, rmdir, readfile, readlink, rename, stat, unlink, writefile } from 'fs';
import { statvfs } from '/usr/libexec/milkflint/disk-space.uc';
import { blkid_field, disk_folder, disk_key, disk_mark, disk_name, disk_serial, disk_ssd, ejected_mark, mount_disk, mounted_fs } from '/usr/libexec/milkflint/usb-disk.uc';
import { folder_list, share_folder } from '/usr/libexec/milkflint/usb-folders.uc';
import { apply_media, media_libraries } from '/usr/libexec/milkflint/usb-media.uc';
import { set_share, share_choices, share_uses } from '/usr/libexec/milkflint/usb-samba.uc';

function enabled() {
	return cursor().get('milkflint', 'usb', 'sharing') == '1';
}

// The kernel assigns a new disk sequence number on reconnect, even for
// identical sticks without serial numbers. Never accept a non-USB block device.
function usb_sequence(name) {
	if (type(name) != 'string' || !match(name, /^sd[a-z]+$/s) ||
	    !match(readlink('/sys/block/' + name) ?? '', /\/usb[0-9]+\//))
		return '';
	const seq = trim(readfile('/sys/block/' + name + '/diskseq') ?? '');
	return match(seq, /^[0-9]+$/s) ? seq : '';
}

function disk_id(name) {
	const seq = usb_sequence(name);
	if (!seq)
		return '';
	const size = trim(readfile('/sys/block/' + name + '/size') ?? '');
	if (!match(size, /^[1-9][0-9]*$/s))
		return '';
	// A restart resets the kernel's disk sequence counter.
	const boot = trim(readfile('/proc/sys/kernel/random/boot_id') ?? '');
	if (!boot)
		return '';
	const id = join(' ', filter([ seq, size, disk_serial(name), disk_mark(name), boot ], (word) => word != ''));
	return seq == usb_sequence(name) ? id : '';
}

// System mounts, swap and disks in use by another storage layer must stay in place.
function in_use(name) {
	for (let line in split(readfile('/proc/swaps') ?? '', '\n'))
		if (replace(split(line, /[ \t]+/)[0], /[0-9]+$/, '') == '/dev/' + name)
			return true;
	for (let line in split(readfile('/proc/mounts') ?? '', '\n')) {
		const fields = split(line, ' ');
		if (replace(fields[0], /[0-9]+$/, '') == '/dev/' + name && !match(fields[1], /^\/mnt\//))
			return true;
	}
	for (let part in [ name, ...(lsdir('/sys/block/' + name) ?? []) ])
		if (match(part, /^sd[a-z]+[0-9]*$/s) && length(lsdir('/sys/class/block/' + part + '/holders') ?? []))
			return true;
	return false;
}

// Is there while the router makes a new file system on this disk, and stays if that failed. The size
// and the serial number stay the same when somebody unplugs the disk and connects it again.
function broken_mark(name) {
	const disk = trim(readfile(`/sys/block/${name}/size`) ?? '') + ' ' + disk_serial(name);
	return '/tmp/milkflint-usb-broken-' + replace(disk, /[^A-Za-z0-9]/g, '-');
}

function mount_of(dev) {
	for (let line in split(readfile('/proc/mounts') ?? '', '\n')) {
		const f = split(line, ' ');
		if (f[0] == '/dev/' + dev)
			return f[1];
	}
	return '';
}

// The router has one USB controller for each port. 0 if the port is not known.
function usb_port(name) {
	const path = readlink(`/sys/block/${name}`) ?? '';
	return index(path, '/11190000.usb/') >= 0 ? 1 : index(path, '/11200000.usb/') >= 0 ? 2 : 0;
}

// A part of a disk: a partition, or the disk itself if it has no partition table.
function part_of(dev, bytes) {
	const fstype = blkid_field(dev, 'TYPE');
	const mount = mount_of(dev);
	const space = mount == '' ? null : statvfs(mount);
	return {
		name: dev,
		bytes,
		mount,
		folder: mount || disk_folder(dev),
		// All are 0 if the disk is not mounted.
		used: space ? space.totalsize - space.freesize : 0,
		total: space?.totalsize ?? 0,
		// Less than total - used: ext4 keeps some blocks for root.
		free: space ? space.bavail * space.frsize : 0,
		uuid: blkid_field(dev, 'UUID'),
		// Only ext4 counts its errors. For the other kinds the router does not know.
		healthy: trim(readfile(`/sys/fs/ext4/${dev}/errors_count`) ?? '') == '0',
		fstype,
		label: blkid_field(dev, 'LABEL'),
		ready: fstype == '' ? 'unreadable' : 'ready',
	};
}

// The page shows one part of each disk: the largest that the kernel of the router can open.
function main_part(parts) {
	let best = null;
	for (let part in parts) {
		if (part.fstype in [ 'ext4', 'exfat', 'ntfs', 'vfat' ] && (!best || part.bytes > best.bytes))
			best = part;
	}
	return best?.name ?? '';
}

function disks() {
	const out = [];
	for (let name in lsdir('/sys/block') ?? []) {
		const id = disk_id(name);
		if (id == '')
			continue;
		const size = +trim(readfile(`/sys/block/${name}/size`) ?? '0') * 512;
		const parts = [];
		for (let part in lsdir(`/sys/block/${name}`) ?? []) {
			if (!match(part, /^sd[a-z]+[0-9]+$/s) || substr(part, 0, length(name)) != name)
				continue;
			push(parts, part_of(part, +trim(readfile(`/sys/block/${name}/${part}/size`) ?? '0') * 512));
		}
		// A file system can be on the disk itself, with no partition table.
		if (length(parts) == 0 && blkid_field(name, 'TYPE') != '')
			push(parts, part_of(name, size));
		const blank = length(parts) == 0;
		const part = main_part(parts);
		// The last format of this disk did not finish.
		const broken = part == '' && stat(broken_mark(name)) != null;
		push(out, { name, id, model: disk_name(name), ssd: disk_ssd(name), port: usb_port(name), serial: disk_serial(name), label: blkid_field(name, 'LABEL'), bytes: size, parts, part, blank, broken, ejected: trim(readfile(ejected_mark(name)) ?? '') == id });
	}
	return out;
}

function accounts() {
	const out = [];
	for (let line in split(readfile('/etc/samba/smbpasswd') ?? '', '\n')) {
		const name = split(line, ':')[0] ?? '';
		if (match(name, /^[a-z_][a-z0-9_-]{0,31}$/s))
			push(out, { name: name });
	}
	return out;
}

// All shares, also the paused ones.
function each_share(fn) {
	cursor().foreach('samba4', null, function(s) {
		if (s['.type'] == 'sambashare' || s['.type'] == 'mf_paused')
			fn(s);
	});
}

function shares() {
	const out = [];
	const all_accounts = map(accounts(), (account) => account.name);
	each_share(function(s) {
		const path = s.path ?? '';
		push(out, {
			section: s['.name'] ?? '',
			name: s.name ?? '',
			path,
			...share_choices(s, all_accounts),
			// The disk is there, but the folder is not.
			missing: mounted_fs(path) != '' && stat(path)?.type != 'directory',
		});
	});
	return out;
}

// The shares of Samba and the media libraries.
function all_shares() {
	const media = map(media_libraries(), (m) => ({
		...m,
		type: 'media',
		access: 'guests',
		people: [],
		guestWrite: false,
		show: false,
		missing: mounted_fs(m.path) != '' && stat(m.path)?.type != 'directory',
	}));
	return [ ...shares(), ...media ];
}

function is_media(section) {
	return match(section, /^mf_media_[0-9]+$/s) && cursor().get('milkflint', section) == 'usb_media';
}

// The settings file that has this share.
function file_of(section) {
	return is_media(section) ? 'milkflint' : 'samba4';
}

// Is this the section of a share, active or paused?
function is_share(section) {
	return match(section, /^[A-Za-z0-9_]+$/s) && cursor().get('samba4', section) in [ 'sambashare', 'mf_paused' ];
}

// Is this folder on the disk? Also true for a disk that is not mounted now.
function on_disk(disk, path) {
	return length(filter(disk.parts, (part) => part.folder && part.folder != '/' && index(path + '/', part.folder + '/') == 0)) > 0;
}

function shares_on(disk) {
	return map(filter(all_shares(), (share) => on_disk(disk, share.path)), (share) => share.section);
}

// The disks that the router remembers and that are not connected now.
function absent(found) {
	const connected = {};
	for (let disk in found) {
		for (let part in disk.parts)
			connected['mf_usb_' + disk_key(part.name)] = true;
	}
	const out = [];
	cursor().foreach('fstab', 'mount', function(s) {
		if (index(s['.name'], 'mf_usb_') != 0 || connected[s['.name']])
			return;
		const folder = s.target ?? '';
		push(out, {
			key: substr(s['.name'], length('mf_usb_')),
			model: s.disk_name ?? '',
			bytes: +(s.disk_size ?? '0'),
			serial: s.disk_serial ?? '',
			ssd: s.disk_ssd != '0',
			folder,
			shares: shares_on({ parts: [ { folder } ] }),
		});
	});
	return out;
}

function reserved_account(name) {
	return name == 'root' || name == 'daemon' || name == 'admin' || name == 'nobody' ||
		name == 'ftp' || name == 'network' || name == 'dnsmasq' || name == 'ntp' || name == 'ubus';
}

function unix_user_exists(name) {
	for (let line in split(readfile('/etc/passwd') ?? '', '\n')) {
		if (split(line, ':')[0] == name)
			return true;
	}
	return false;
}

// Share users need a free UID and a matching primary group.
function next_uid() {
	const used = {};
	for (let file in [ '/etc/passwd', '/etc/group' ]) {
		const text = readfile(file);
		if (!text)
			return 0;
		for (let line in split(text, '\n')) {
			const fields = split(line, ':');
			used[fields[2]] = true;
			if (file == '/etc/passwd')
				used[fields[3]] = true;
		}
	}
	for (let uid = 1000; uid < 65534; uid++)
		if (!used['' + uid])
			return uid;
	return 0;
}

// The part of a line in /etc/passwd after the name, for a user that this page makes.
function user_line(uid) {
	return ':x:' + uid + ':' + uid + ':Share user:/mnt:/bin/false\n';
}

// Prepare both files before replacing either. Refuse to overwrite
// concurrent edits and keep the original group if passwd cannot be saved.
function write_users(passwd, group, old_passwd, old_group) {
	const passwd_tmp = '/etc/passwd.milkflint-usb';
	const group_tmp = '/etc/group.milkflint-usb';
	function prepare(path, data) {
		return data && writefile(path, data) == length(data) &&
			chmod(path, 0o644) && system([ 'fsync', path ]) == 0;
	}
	let ok = prepare(passwd_tmp, passwd) && prepare(group_tmp, group) &&
		readfile('/etc/passwd') == old_passwd && readfile('/etc/group') == old_group &&
		rename(group_tmp, '/etc/group');
	if (ok && !rename(passwd_tmp, '/etc/passwd')) {
		if (readfile('/etc/group') == group && prepare(group_tmp, old_group))
			rename(group_tmp, '/etc/group');
		ok = false;
	}
	unlink(passwd_tmp);
	unlink(group_tmp);
	return ok;
}

function ensure_unix_user(name) {
	if (unix_user_exists(name))
		return false;
	const uid = next_uid();
	let passwd = readfile('/etc/passwd');
	let group = readfile('/etc/group');
	const old_passwd = passwd, old_group = group;
	if (!passwd || !group || length(filter(split(group, '\n'), (line) => split(line, ':')[0] == name)))
		return false;
	if (passwd != '' && substr(passwd, length(passwd) - 1, 1) != '\n')
		passwd += '\n';
	if (group != '' && substr(group, length(group) - 1, 1) != '\n')
		group += '\n';
	if (uid < 1000)
		return false;
	return write_users(passwd + name + user_line(uid), group + name + ':x:' + uid + ':\n', old_passwd, old_group) && unix_user_exists(name);
}

// The id of a user that ensure_unix_user made, or '' for each other user.
function share_uid(name) {
	const line = filter(split(readfile('/etc/passwd') ?? '', '\n'), (l) => split(l, ':')[0] == name)[0];
	const uid = split(line ?? '', ':')[2] ?? '';
	return line + '\n' == name + user_line(uid) ? uid : '';
}

// Remove a user that ensure_unix_user made, and no other user.
function remove_unix_user(name) {
	const uid = share_uid(name);
	if (!match(uid, /^[1-9][0-9]+$/s) || +uid < 1000)
		return false;
	const passwd = readfile('/etc/passwd'), group = readfile('/etc/group');
	if (!passwd || !group)
		return false;
	const without = (text, gone) => join('\n', filter(split(text, '\n'), (l) => l != gone));
	return write_users(without(passwd, trim(name + user_line(uid))), without(group, name + ':x:' + uid + ':'), passwd, group);
}

// Samba makes its settings file when it starts. An account can be made before
// that, so smbpasswd gets a settings file with the one line that it needs.
function smbpasswd(args, input) {
	const conf = '/tmp/milkflint-smbpasswd.conf';
	const contents = '[global]\npassdb backend = smbpasswd\n';
	if (writefile(conf, contents) != length(contents))
		return false;
	const p = popen(`smbpasswd -c ${conf} ${args} >/dev/null 2>&1`, 'w');
	if (!p)
		return false;
	const sent = !length(input) || p.write(input) == length(input);
	return p.close() == 0 && sent;
}

function account_name(name) {
	return type(name) == 'string' && match(name, /^[a-z_][a-z0-9_-]{0,31}$/s) && !reserved_account(name);
}

function account_password(password) {
	return type(password) == 'string' && length(password) >= 8 && length(password) <= 256 && index(password, chr(0)) < 0 &&
		!match(password, /[[:cntrl:]]/);
}

function make_account(name, password) {
	const exists = unix_user_exists(name);
	if (exists ? share_uid(name) == '' : !ensure_unix_user(name))
		return false;
	if (smbpasswd('-a -s ' + name, password + '\n' + password + '\n'))
		return true;
	if (!exists)
		remove_unix_user(name);
	return false;
}

function remove_account(name) {
	return share_uid(name) != '' && smbpasswd('-x ' + name, '') && remove_unix_user(name);
}

function account_used(name) {
	let used = false;
	each_share((s) => {
		if (share_uses(s, name))
			used = true;
	});
	return used;
}

const FORMAT_STATUS = '/tmp/milkflint-usb-format.status';

// Seconds since the router started. The time of day can change during a format.
function uptime() {
	return int(split(readfile('/proc/uptime') ?? '0', '.')[0]);
}

// What a format that stopped at this step means for the files on the disk.
const FORMAT_ERRORS = { check: 'check', stop: 'check', unmount: 'check', part: 'pulled', format: 'pulled', mount: 'mount' };

// The last format: its disk, its steps, and the step where it is now. error is check if nothing
// was erased, busy if something still used the disk, pulled if the files are gone, and mount if
// only the last step failed.
function format_status() {
	const none = { state: 'idle', dev: '', steps: [], at: 0, seconds: 0, error: '' };
	let job;
	try {
		job = json(readfile(FORMAT_STATUS) ?? '');
	} catch (e) {
		return none;
	}
	// The script did not get the chance to say that it stopped.
	const gone = job.state == 'running' && (job.pid ? !stat('/proc/' + job.pid) : uptime() - job.start > 15);
	const state = gone ? 'error' : job.state;
	const seconds = job.start == null ? 0 : uptime() - job.start;
	const error = state != 'error' ? '' : job.error == 'busy' ? 'busy' : FORMAT_ERRORS[job.steps[job.at]] ?? 'check';
	return { ...none, dev: job.dev ?? '', steps: job.steps, at: job.at, disk: job.disk, state, seconds, error };
}

function format_busy() {
	return format_status().state == 'running';
}

// wsdd2 shows the router to Windows. It does not know the shares and has no file open on a
// disk, so it only starts and stops with sharing. Its start script sleeps 5 seconds, and
// rpcd answers nobody while it waits, so this runs in the background. Each job waits for
// the one before it, and then reads the saved switch. So the last change wins.
const FOLLOW_WSDD2 = `(
		flock 9
		if [ "$(uci -q get milkflint.usb.sharing)" = 1 ]; then
			/etc/init.d/wsdd2 enable
			/etc/init.d/wsdd2 running || /etc/init.d/wsdd2 start
		else
			/etc/init.d/wsdd2 stop
			/etc/init.d/wsdd2 disable
		fi
	) 9>/tmp/milkflint-usb-wsdd2.lock >/dev/null 2>&1 &`;

function service(on) {
	if (on) {
		if (system('/etc/init.d/samba4 enable && /etc/init.d/samba4 restart >/dev/null 2>&1') != 0)
			return false;
	} else {
		system('/etc/init.d/samba4 stop >/dev/null 2>&1');
		system('/etc/init.d/samba4 disable >/dev/null 2>&1');
	}
	return system(FOLLOW_WSDD2) == 0;
}

function safe_dev(name) {
	return match(name, /^sd[a-z]+[0-9]*$/s);
}

function stop_share_daemons() {
	system('/etc/init.d/minidlna stop >/dev/null 2>&1');
	system('/etc/init.d/samba4 stop >/dev/null 2>&1');
}

// Give Samba time to close files. Only remove mount points created here.
function unmount(point) {
	if (!match(point, /^\/mnt\//))
		return false;
	for (let i = 0; i < 4; i++) {
		if (i)
			sleep(1000);
		if (system([ 'umount', point ]) == 0) {
			if (match(point, /^\/mnt\/usb-[A-Za-z0-9]+$/s))
				rmdir(point);
			return true;
		}
	}
	return false;
}

// The folder where the page's part of a disk is mounted. This mounts it if necessary.
// The id must be the one that the page showed.
function mounted_disk(dev, id) {
	if (id == '' || disk_id(dev) != id)
		return { error: 'changed' };
	const disk = filter(disks(), (d) => d.name == dev && d.id == id)[0];
	if (!disk || disk.ejected)
		return { error: 'changed' };
	const part = disk.part;
	if (part == '')
		return { error: 'mount' };
	if (mount_of(part) == '') {
		if (!mount_disk(part))
			return { error: 'mount' };
		apply_media();
	}
	const root = mount_of(part);
	if (disk_id(dev) != id)
		return { error: 'changed' };
	return match(root, /^\/mnt\//) ? { root } : { error: 'mount' };
}

// After a change of a share: sharing is on while a share is active, and the servers follow it.
function follow_shares() {
	const active = length(filter(shares(), (share) => !share.paused)) > 0;
	const c = cursor();
	c.set('milkflint', 'usb', 'usb');
	c.set('milkflint', 'usb', 'sharing', active ? '1' : '0');
	if (!c.commit('milkflint'))
		return false;
	return service(active);
}

// OpenWrt can change an automatic name after an edit. This one stays.
function new_section(c, file, prefix) {
	let n = 1;
	while (c.get(file, prefix + n) != null)
		n++;
	return prefix + n;
}

// Make a media library. Samba does not know it.
function save_media(a) {
	const found = mounted_disk(a.dev, a.id);
	if (found.error)
		return { ok: false, error: found.error };
	const path = share_folder(found.root, a.path, a.make, mounted_fs(found.root) == 'ext4');
	if (path == '')
		return { ok: false, error: 'path' };
	const c = cursor();
	c.load('milkflint');
	const section = new_section(c, 'milkflint', 'mf_media_');
	if (!c.set('milkflint', section, 'usb_media') || !c.set('milkflint', section, 'path', path) || !c.commit('milkflint') || !apply_media())
		return { ok: false, error: 'save' };
	return { ok: true, section };
}

// Why the router refuses these choices for a share, or ''. This changes nothing.
function share_error(a) {
	const old = a.section == '' ? null : filter(shares(), (share) => share.section == a.section)[0];
	if (a.section != '' && !old)
		return 'changed';
	const same_name = (share) => share.section != a.section && lc(share.name) == lc(a.name);
	if (type(a.name) != 'string' || !match(a.name, /^[A-Za-z0-9._-]{1,32}$/s) || lc(a.name) in [ 'global', 'homes', 'printers' ] || length(filter(shares(), same_name)))
		return 'name';
	if (!(a.type in [ 'shared', 'tm' ]) || !(a.access in [ 'accounts', 'both', 'guests' ]))
		return 'people';
	if (type(a.people) != 'array' || length(a.people) > 128)
		return 'people';
	const known = map(accounts(), (account) => account.name);
	const seen = {};
	for (let p in a.people) {
		if (type(p) != 'object' || type(p.name) != 'string' || type(p.write) != 'bool' || seen[p.name])
			return 'people';
		seen[p.name] = true;
		if (!account_name(p.name))
			return 'account';
		// An empty password keeps the present one. A new account must not take over a user of the router.
		if (p.password ? !account_password(p.password) : !(p.name in known))
			return 'account';
		if (p.password && unix_user_exists(p.name) && share_uid(p.name) == '')
			return 'account';
	}
	return length(a.people) || a.access == 'guests' ? '' : 'people';
}

return {
	'milkflint.usb': {
		status: {
			call: function() {
				// Finding the disks takes the most time here, so it is done once.
				const found = disks();
				return {
					host: cursor().get_first('system', 'system', 'hostname') ?? '',
					disks: map(found, (disk) => ({ ...disk, shares: shares_on(disk) })),
					absent: absent(found),
					shares: all_shares(),
					accounts: accounts(),
					format: format_status(),
				};
			}
		},
		// The folders of a disk that can be shared. This mounts the disk if necessary.
		folder_list: {
			args: { dev: '', id: '', path: '' },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				const found = mounted_disk(req.args.dev, req.args.id);
				if (found.error)
					return { ok: false, error: found.error };
				const list = folder_list(found.root, req.args.path);
				return list ? { ok: true, ...list } : { ok: false, error: 'path' };
			}
		},
		mount: {
			args: { dev: '', on: true },
			call: function(req) {
				const dev = req.args.dev;
				if (format_busy())
					return { ok: false, mount: '', error: 'busy' };
				if (!safe_dev(dev) || !usb_sequence(replace(dev, /[0-9]+$/, '')))
					return { ok: false, mount: '' };
				const point = mount_of(dev);
				let ok = false;
				if (req.args.on) {
					ok = mount_disk(dev);
				} else {
					system('/etc/init.d/minidlna stop >/dev/null 2>&1');
					system('/etc/init.d/samba4 stop >/dev/null 2>&1');
					ok = unmount(point);
					if (enabled())
						service(true);
				}
				apply_media();
				return { ok, mount: mount_of(dev) };
			}
		},
		// Unmount all of a disk, so that a person can unplug it. The entries in fstab stay.
		eject: {
			args: { dev: '', id: '' },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				const dev = req.args.dev;
				const id = disk_id(dev);
				if (id == '' || req.args.id != id)
					return { ok: false, error: 'changed' };
				const disk = filter(disks(), (d) => d.name == dev && d.id == id)[0];
				if (!disk || disk.ejected || usb_sequence(dev) != split(id, ' ')[0])
					return { ok: false, error: 'changed' };
				if (in_use(dev))
					return { ok: false, error: 'in_use' };
				stop_share_daemons();
				let ok = true;
				for (let part in disk.parts) {
					const point = mount_of(part.name);
					if (point != '' && !unmount(point))
						ok = false;
				}
				if (ok)
					ok = disk_id(dev) == id && writefile(ejected_mark(dev), id) == length(id);
				if (enabled())
					service(true);
				apply_media();
				return ok ? { ok } : { ok, error: 'in_use' };
			}
		},
		// Remove an absent disk and its shares from the settings. The files stay on the disk.
		forget: {
			args: { key: '' },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				const disk = filter(absent(disks()), (d) => d.key == req.args.key)[0];
				if (!disk)
					return { ok: false, error: 'changed' };
				const c = cursor();
				const files = {};
				for (let section in disk.shares) {
					const file = file_of(section);
					files[file] = true;
					if (!c.delete(file, section))
						return { ok: false, error: 'save' };
				}
				for (let file in keys(files))
					if (!c.commit(file))
						return { ok: false, error: 'save' };
				if (!c.delete('fstab', 'mf_usb_' + disk.key) || !c.commit('fstab') || !follow_shares() || !apply_media())
					return { ok: false, error: 'save' };
				return { ok: true };
			}
		},
		// Make a share, or change one. An empty section is a new share. With a section, an empty
		// dev keeps the folder.
		share_save: {
			args: { section: '', dev: '', id: '', path: '', make: false, type: 'shared', name: '', access: '', people: [], guestWrite: false, show: true },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				const a = { path: '', make: false, dev: '', id: '', guestWrite: false, ...req.args };
				if (a.type == 'media')
					return save_media(a);
				a.section ??= '';
				a.show ??= true;
				// Guests need no account, and backups are never for guests.
				a.people = a.access == 'guests' && a.type != 'tm' ? [] : a.people ?? [];
				a.access = a.type == 'tm' ? 'accounts' : a.access;
				const error = share_error(a);
				if (error)
					return { ok: false, error };
				const old = filter(shares(), (share) => share.section == a.section)[0];
				const keep = old && a.dev == '';
				const found = keep ? { root: old.path } : mounted_disk(a.dev, a.id);
				if (found.error)
					return { ok: false, error: found.error };
				// The disk of a present backup share can be absent.
				if (a.type == 'tm' && mounted_fs(found.root) != 'ext4' && !(keep && old.type == 'tm'))
					return { ok: false, error: 'format' };
				const path = keep ? old.path : share_folder(found.root, a.path, a.make);
				if (path == '')
					return { ok: false, error: 'path' };
				for (let p in a.people) {
					if (p.password && !make_account(p.name, p.password))
						return { ok: false, error: 'account' };
				}
				const c = cursor();
				c.load('samba4');
				const section = old ? a.section : new_section(c, 'samba4', 'mf_');
				if ((!old && !c.set('samba4', section, 'sambashare')) || !set_share(c, section, { ...a, path }))
					return { ok: false, error: 'save' };
				if (!c.commit('samba4') || !follow_shares())
					return { ok: false, error: 'save' };
				return { ok: true, section };
			}
		},
		// A paused share keeps its settings, and nobody can open it.
		share_pause: {
			args: { section: '', paused: true },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				const section = req.args.section;
				if (is_media(section)) {
					const c = cursor();
					if (req.args.paused)
						c.set('milkflint', section, 'paused_at', '' + time());
					else
						c.delete('milkflint', section, 'paused_at');
					if (!c.commit('milkflint') || !apply_media())
						return { ok: false, error: 'save' };
					return { ok: true };
				}
				if (!is_share(section))
					return { ok: false };
				const c = cursor();
				c.load('samba4');
				c.set('samba4', section, req.args.paused ? 'mf_paused' : 'sambashare');
				if (req.args.paused)
					c.set('samba4', section, 'mf_paused_at', '' + time());
				else
					c.delete('samba4', section, 'mf_paused_at');
				if (!c.commit('samba4') || !follow_shares())
					return { ok: false, error: 'save' };
				return { ok: true };
			}
		},
		// Delete a share, and those of the accounts that no other share uses. The files stay.
		share_delete: {
			args: { section: '', accounts: [] },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				if (is_media(req.args.section)) {
					const c = cursor();
					c.delete('milkflint', req.args.section);
					if (!c.commit('milkflint') || !apply_media())
						return { ok: false, error: 'save' };
					return { ok: true };
				}
				if (!is_share(req.args.section))
					return { ok: false };
				const c = cursor();
				c.load('samba4');
				const old = c.get_all('samba4', req.args.section);
				if (!old || !c.delete('samba4', req.args.section) || !c.commit('samba4') || !follow_shares())
					return { ok: false, error: 'save' };
				for (let name in req.args.accounts ?? []) {
					if (account_name(name) && share_uses(old, name) && !account_used(name) && !remove_account(name))
						return { ok: false, error: 'account_remove' };
				}
				return { ok: true };
			}
		},
		format_status: {
			call: function() {
				return format_status();
			}
		},
		// Forget how the last format ended.
		format_close: {
			call: function() {
				if (format_busy())
					return { ok: false, error: 'busy' };
				unlink(FORMAT_STATUS);
				return { ok: true };
			}
		},
		// Erase a disk. confirm is the word erase, or empty for a disk with nothing on it.
		format: {
			args: { dev: '', id: '', fs: 'ext4', label: '', confirm: '' },
			call: function(req) {
				const dev = req.args.dev;
				const fs = req.args.fs;
				const label = req.args.label ?? '';
				if (fs != 'ext4' && fs != 'exfat')
					return { ok: false, error: 'fs' };
				if (!match(label, /^[A-Za-z0-9-]{1,11}$/s) || length(label) > 11)
					return { ok: false, error: 'label' };
				if (format_busy())
					return { ok: false, error: 'busy' };
				const id = disk_id(dev);
				if (id == '' || req.args.id != id)
					return { ok: false, error: 'changed' };
				const disk = filter(disks(), (d) => d.name == dev && d.id == id)[0];
				if (!disk || disk.ejected || usb_sequence(dev) != split(id, ' ')[0])
					return { ok: false, error: 'changed' };
				if (in_use(dev))
					return { ok: false, error: 'in_use' };
				if (req.args.confirm !== 'erase')
					return { ok: false, error: 'confirm' };
				const gpt = fs == 'ext4' ? '0FC63DAF-8483-4772-8E79-3D69D8477DE4' : 'EBD0A0A2-B9E5-4433-87C0-68B6B72699C7';
				const mkfs = fs == 'ext4' ? 'mkfs.ext4 -F -L ' + label : 'mkfs.exfat -L ' + label;
				const sharing = enabled() ? '1' : '0';
				const media = `ucode -e 'import { apply_media } from "/usr/libexec/milkflint/usb-media.uc"; apply_media();'`;
				// The new file system gets a new UUID, so the old entry and the old shares cannot work.
				let unplan = '';
				for (let part in disk.parts) {
					const key = disk_key(part.name);
					if (key)
						unplan += `uci -q delete fstab.mf_usb_${key}\n`;
				}
				unplan += 'uci -q commit fstab\n';
				let forget = '';
				const its_shares = shares_on(disk);
				for (let section in its_shares) {
					if (!is_media(section) && !is_share(section))
						return { ok: false, error: 'changed' };
					forget += `uci -q delete ${file_of(section)}.${section}\n`;
				}
				forget += 'for file in samba4 milkflint; do uci -q commit $file; done\n';
				// Only the steps that this disk needs.
				const mounted = length(filter(disk.parts, (part) => part.mount != '')) > 0;
				const steps = [ 'check', ...(length(its_shares) ? [ 'stop' ] : []), ...(mounted ? [ 'unmount' ] : []), 'part', 'format', 'mount' ];
				// The page must also know the disk when somebody unplugs it.
				const shown = { model: disk.model, bytes: disk.bytes, serial: substr(disk.serial, -4), ssd: disk.ssd };
				const job = { dev, steps, start: uptime(), disk: shown };
				const pending = sprintf('%J\n', { ...job, state: 'running', at: 0 });
				if (writefile(FORMAT_STATUS, pending) != length(pending))
					return { ok: false, error: 'start' };
				const script = '/tmp/milkflint-usb-format.sh';
				const quote = (word) => "'" + replace(word, /'/g, "'\\''") + "'";
				const body = (
					'#!/bin/sh\n' +
					'status=' + FORMAT_STATUS + '\n' +
					'job=' + quote(replace(sprintf('%J', job), /\}$/, '')) + '\n' +
					'steps="' + join(' ', steps) + '"\n' +
					'broken=' + quote(broken_mark(dev)) + '\n' +
					'at=0\n' +
					// Replace the file in one step, so that the page never reads a part of it.
					'save() { printf \'%s,"state":"%s","at":%d,"error":"%s","pid":%d}\\n\' "$job" "$1" "$at" "$2" $$ > "$status.new" && mv "$status.new" "$status"; }\n' +
					'step() {\n' +
					'  n=0\n' +
					'  for s in $steps; do [ "$s" = "$1" ] && at=$n; n=$((n+1)); done\n' +
					'  save running\n' +
					'}\n' +
					// After the shares of this disk are gone: sharing stays on only while a share is active.
					'follow() {\n' +
					(sharing == '1' ?
						'  if uci -q show samba4 | grep -q "=sambashare$"; then\n' +
						'    /etc/init.d/samba4 restart >/dev/null 2>&1\n' +
						'  else\n' +
						'    uci set milkflint.usb.sharing=0; uci commit milkflint\n' +
						'    /etc/init.d/samba4 stop >/dev/null 2>&1; /etc/init.d/samba4 disable >/dev/null 2>&1\n' +
						FOLLOW_WSDD2 + '\n' +
						'  fi\n' : '') +
					'  ' + media + '\n' +
					'}\n' +
					'save running\n' +
					'dev=' + dev + '\n' +
					'want=' + quote(trim(trim(readfile(`/sys/block/${dev}/size`) ?? '') + ' ' + disk_serial(dev))) + '\n' +
					'want_mark=' + quote(disk_mark(dev)) + '\n' +
					'finished=0\n' +
					'fail() { finished=1; follow; save error "$1"; exit 1; }\n' +
					'trap \'[ "$finished" = 1 ] || fail interrupted\' EXIT\n' +
					'trap \'exit 1\' TERM INT HUP\n' +
					'seq=' + quote(split(id, ' ')[0]) + '\n' +
					'check_id() {\n' +
					'  read current_seq < /sys/block/$dev/diskseq && [ "$current_seq" = "$seq" ] || fail changed\n' +
					'  size=\n' +
					'  serial=\n' +
					'  [ -r /sys/block/$dev/size ] && read size < /sys/block/$dev/size\n' +
					'  [ -r /sys/block/$dev/device/../../../../serial ] && read serial < /sys/block/$dev/device/../../../../serial\n' +
					'  now=$size\n' +
					'  [ -n "$serial" ] && now="$size $serial"\n' +
					'  [ "$now" = "$want" ] || fail changed\n' +
					'}\n' +
					// Only before the erase: a new partition table is a new mark.
					'check_mark() {\n' +
					'  mark=$(blkid -p -o value -s PTUUID -s UUID /dev/$dev 2>/dev/null | tr -s "\\n" " " | sed "s/ *$//")\n' +
					'  [ "$mark" = "$want_mark" ] || fail changed\n' +
					'}\n' +
					'check_id\n' +
					'check_mark\n' +
					'step stop\n' +
					'/etc/init.d/minidlna stop >/dev/null 2>&1\n' +
					'/etc/init.d/samba4 stop >/dev/null 2>&1\n' +
					'step unmount\n' +
					// The partitions, or the disk itself if it has no partition table. procd does not wait
					// until Samba has closed its files, so try for 10 seconds.
					'mounts() { sed -n "s|^/dev/$dev[0-9]* \\([^ ]*\\) .*|\\1|p" /proc/mounts; }\n' +
					'i=0; while [ -n "$(mounts)" ] && [ "$i" -lt 10 ]; do\n' +
					'  [ "$i" = 0 ] || sleep 1\n' +
					'  i=$((i+1))\n' +
					'  for point in $(mounts); do umount "$point" >/dev/null 2>&1 && case "$point" in /mnt/usb-*) rmdir "$point" >/dev/null 2>&1;; esac; done\n' +
					'done\n' +
					'[ -z "$(mounts)" ] || fail busy\n' +
					'check_id\n' +
					'check_mark\n' +
					'step part\n' +
					': > "$broken" || fail interrupted\n' +
					// sfdisk wipes only what it sees, and the memory of the router can still have the old start of the disk.
					'blockdev --flushbufs /dev/$dev >/dev/null 2>&1 || fail busy\n' +
					'check_id\n' +
					'printf "label: gpt\\n, , ' + gpt + '\\n" > /tmp/milkflint-usb-$dev.sfdisk\n' +
					'sfdisk --wipe always --wipe-partitions always /dev/$dev < /tmp/milkflint-usb-$dev.sfdisk >/dev/null 2>&1 || fail partition\n' +
					// The old files are gone only now. A format that stops earlier keeps the shares and remembers
					// the disk, or the page could not show the shares of a disk that somebody pulled out.
					unplan +
					forget +
					'rm -f /tmp/milkflint-usb-$dev.sfdisk\n' +
					'blockdev --rereadpt /dev/$dev >/dev/null 2>&1 || true\n' +
					'i=0; while [ ! -b /dev/${dev}1 ] && [ "$i" -lt 20 ]; do i=$((i+1)); sleep 1; done\n' +
					'[ -b /dev/${dev}1 ] || fail partition\n' +
					'check_id\n' +
					'step format\n' +
					mkfs + ' /dev/${dev}1 >/dev/null 2>&1 || fail format\n' +
					'check_id\n' +
					'rm -f "$broken"\n' +
					'step mount\n' +
					// After a new partition table, OpenWrt unmounts the old partition, often late. It starts one
					// hotplug-call for each event, so wait until there is none two times in sequence.
					'i=0; n=0; while [ "$n" -lt 2 ] && [ "$i" -lt 20 ]; do pgrep hotplug-call >/dev/null && n=0 || n=$((n+1)); i=$((i+1)); sleep 1; done\n' +
					'check_id\n' +
					`ucode -e 'import { mount_disk } from "/usr/libexec/milkflint/usb-disk.uc"; exit(mount_disk("${dev}1") ? 0 : 1);' || fail mount\n` +
					'follow\n' +
					'finished=1\n' +
					'trap - EXIT\n' +
					'at=' + length(steps) + '\n' +
					'save complete\n'
				);
				if (writefile(script, body) != length(body) || !chmod(script, 0o700)) {
					unlink(FORMAT_STATUS);
					return { ok: false, error: 'start' };
				}
				if (system('/tmp/milkflint-usb-format.sh >/tmp/milkflint-usb-format.out 2>&1 &') != 0) {
					unlink(FORMAT_STATUS);
					return { ok: false, error: 'start' };
				}
				return { ok: true, started: true };
			}
		},
		save_account: {
			args: { name: '', password: '' },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				const name = req.args.name;
				const password = req.args.password;
				if (!account_name(name) || !account_password(password) || !make_account(name, password))
					return { ok: false };
				return { ok: true, accounts: accounts() };
			}
		},
		delete_account: {
			args: { name: '' },
			call: function(req) {
				if (format_busy())
					return { ok: false, error: 'busy' };
				const name = req.args.name;
				if (!account_name(name))
					return { ok: false };
				if (account_used(name))
					return { ok: false, error: 'in_use' };
				if (!remove_account(name))
					return { ok: false, error: 'account_remove' };
				return { ok: true, accounts: accounts() };
			}
		}
	}
};
