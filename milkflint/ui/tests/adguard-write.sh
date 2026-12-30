#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# A failed key write must leave the AdGuard Home account unchanged.
cat > "$tmp/key.uc" <<'UCODE'
let token = 'short', writable = false, calls = 0;
const agh = {
	random_token: () => token,
	write_atomic: () => writable,
	bcrypt: (value) => { calls++; return value; }
};
function mkdir() {}
function chmod() { return true; }
function unlink() { calls++; }
function readfile() { return null; }
UCODE
sed -n '/^function api_key(/,/^}/p' adguardhome/rpcd.uc >> "$tmp/key.uc"
cat >> "$tmp/key.uc" <<'UCODE'
assert(api_key(true) == null && calls == 0);
token = '0123456789abcdef0123456789abcdef';
assert(api_key(true) == null && calls == 0);
writable = true;
assert(api_key(true) === token && calls == 1);
UCODE
ucode "$tmp/key.uc"

cat > "$tmp/write.uc" <<'UCODE'
let fail = '', removed = 0, installs = 0;
function chmod() { return fail != 'mode'; }
function rename() { if (fail == 'rename') return false; installs++; return true; }
function unlink() { removed++; }
function sync_file() { return fail == 'sync' ? 1 : 0; }
function open() {
	return { write: (v) => length(v) - (fail == 'write' ? 1 : 0), close: () => fail != 'close' };
}
UCODE
sed -n '/^export function write_atomic(/,/^};/p' adguardhome/bin/adguardhome.uc |
	sed 's/^export //;s/system(/sync_file(/g' >>"$tmp/write.uc"
cat >> "$tmp/write.uc" <<'UCODE'
for (let step in [ 'write', 'close', 'mode', 'sync', 'rename' ]) {
	fail = step;
	assert(!write_atomic('/srv/test.conf', 'abc') && installs == 0);
}
assert(removed == 5);
fail = '';
assert(write_atomic('/srv/test.conf', 'abc') && installs == 1);
UCODE
ucode "$tmp/write.uc"
