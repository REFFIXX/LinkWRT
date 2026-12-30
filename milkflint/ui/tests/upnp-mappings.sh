#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/upnp"
{
	cat <<'EOF'
let running = false, fail = false, refused = false, restart = true;
let files = { v4: true, v6: true };
function lease_file() { return 'v4'; }
function lease_file6() { return 'v6'; }
function cursor() { return {get: () => '1'}; }
function system(cmd) {
	if (index(cmd, ' stop ') >= 0) {
		if (!running || refused) return 1;
		running = false;
		return 0;
	}
	if (index(cmd, ' start ') >= 0) { running = restart; return restart ? 0 : 1; }
	return running ? 0 : 1;
}
function access(file) { return files[file]; }
function readfile(file) { return file=='v4' ? 'TCP:42:192.0.2.1:42:0:Game' : ''; }
function unlink(file) {
	if (file=='v4' && fail) return false;
	files[file]=false;
	return true;
}
function methods() {
EOF
	sed -n '/^return {$/,$p' rpcd.uc
	cat <<'EOF'
}
const ops = methods()['milkflint.upnp'];
assert(length(ops.mappings.call().mappings)==0);
running=true;
assert(length(ops.mappings.call().mappings)==1);
refused=true;
assert(!ops.clear.call().cleared && files.v4 && files.v6);
refused=false;
running=false;
fail=true;
assert(!ops.clear.call().cleared && files.v4 && !files.v6 && running);
fail=false;
restart=false;
let result=ops.clear.call();
assert(result.cleared && result.restart_failed && !files.v4 && !running);
restart=true;
assert(ops.clear.call().cleared && running);
EOF
} | ucode -
