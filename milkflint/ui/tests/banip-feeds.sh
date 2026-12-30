#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/banip"
{
	cat <<'EOF'
const OWN_FEEDS='/etc/milkflint/feeds-test';
let bad='', installed=false, deleted=false;
function mkdir(dir,mode) { assert(mode==0o700); }
function open(tmp,mode,perm) {
	assert(perm==0o600);
	return { write: (s) => length(s)-(bad=='short' ? 1 : 0), close: () => bad!='close' };
}
function chmod(name,mode) {
	assert(mode==(name=='/etc/milkflint' ? 0o700 : 0o600));
	return bad!=(mode==0o700 ? 'dir' : 'mode');
}
function system(cmd) { assert(cmd[0]=='fsync'); return bad=='sync' ? 1 : 0; }
function rename(tmp,name) { installed=bad!='rename'; return installed; }
function unlink(tmp) { deleted=true; }
EOF
	sed -n '/^export function write_atomic(/,/^};/p; /^export function save_feeds(/,/^};/p' bin/banip.uc | sed 's/^export //'
	cat <<'EOF'
for (let key in ['dir','short','close','mode','sync','rename']) {
	bad=key;
	deleted=false;
	assert(!save_feeds({}) && !installed && deleted==(key!='dir'));
}
bad='';
deleted=false;
assert(save_feeds({}) && installed && !deleted);
EOF
} | ucode -
