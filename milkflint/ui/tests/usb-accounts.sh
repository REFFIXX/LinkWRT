#!/bin/sh
# Exercise the account writer against an in-memory pair of files.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/usb-share"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/test.uc" <<'UCODE'
const passwd = 'x:x:1000:1001:x:/tmp:/bin/false\n', group = 'y:x:1002:\n';
const files = { '/etc/passwd': passwd, '/etc/group': group };
let short = false, conflict = false, fail = false;
function readfile(path) { return files[path]; }
function writefile(path, data) {
	files[path] = data;
	return short ? 1 : length(data);
}
function chmod(path, mode) { return mode == 0o644; }
function sync_file(args) {
	if (conflict) files['/etc/passwd'] = 'edited';
	return 0;
}
function unlink(path) { delete files[path]; }
function rename(from, to) {
	if (fail && to == '/etc/passwd') return false;
	files[to] = files[from];
	delete files[from];
	return true;
}
UCODE
sed -n '/^function next_uid(/,/^}/p; /^function write_users(/,/^}/p; /^function account_password(/,/^}/p' rpcd.uc |
	sed 's/system(/sync_file(/g' >> "$tmp/test.uc"
cat >> "$tmp/test.uc" <<'UCODE'
assert(next_uid() == 1003);
assert(account_password('long-enough') && !account_password('a-line\nbreak'));
short = true;
assert(!write_users('changed', 'changed', passwd, group));
assert(files['/etc/passwd'] == passwd && files['/etc/group'] == group);
short = false; conflict = true;
assert(!write_users('changed', 'changed', passwd, group));
assert(files['/etc/passwd'] == 'edited' && files['/etc/group'] == group);
files['/etc/passwd'] = passwd; conflict = false; fail = true;
assert(!write_users('changed', 'changed', passwd, group));
assert(files['/etc/group'] == group);
fail = false;
assert(write_users('changed', 'changed', passwd, group));
assert(files['/etc/passwd'] == 'changed' && files['/etc/group'] == 'changed');
UCODE
ucode "$tmp/test.uc"
