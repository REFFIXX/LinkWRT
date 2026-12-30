#!/bin/sh
# No block device is opened by this test.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/usb-share"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/test.uc" <<'UCODE'
let seq = '12', boot = 'before', usb = true, holder = false;
let files = { '/proc/swaps': '', '/proc/mounts': '', '/sys/block/sda/size': '256' };
function readfile(path) {
	if (path == '/sys/block/sda/diskseq') return seq;
	if (path == '/proc/sys/kernel/random/boot_id') return boot;
	return files[path];
}
function readlink() { return usb ? '/devices/usb1/1-1/block/sda' : '/devices/ata1/block/sda'; }
function lsdir(path) { return path == '/sys/block/sda' ? [ 'sda1' ] : holder ? [ 'dm-1' ] : []; }
function disk_serial() { return ''; }
function disk_mark() { return ''; }
UCODE
sed -n '/^function usb_sequence(/,/^}/p; /^function disk_id(/,/^}/p; /^function in_use(/,/^}/p' rpcd.uc >> "$tmp/test.uc"
cat >> "$tmp/test.uc" <<'UCODE'
const id = disk_id('sda');
assert(id && !in_use('sda'));
seq = '13'; assert(disk_id('sda') != id);
seq = '12'; boot = 'next'; assert(disk_id('sda') != id);
seq = ''; assert(!disk_id('sda'));
seq = '12'; usb = false; assert(!disk_id('sda'));
files['/proc/mounts'] = '/dev/sda1 /overlay ext4 rw 0 0\n';
assert(in_use('sda'));
files['/proc/mounts'] = '/dev/sda1 /mnt/usb-01 ext4 rw 0 0\n';
assert(!in_use('sda'));
files['/proc/swaps'] = '/dev/sda2 partition 2048 0 -2\n';
assert(in_use('sda'));
files['/proc/swaps'] = ''; holder = true;
assert(in_use('sda'));
UCODE
ucode "$tmp/test.uc"
