#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/firewall-log"
{
	cat <<'EOF'
const KEY='key', ACCOUNT='account';
let files={}, bad='';
function access(path) { return files[path]; }
function unlink(path) {
	if (path==bad) return false;
	delete files[path];
	return true;
}
function clear() {
EOF
	sed -n '/if (key == .* && account == .*{/,/^[[:space:]]*}$/p' rpcd.uc | sed '1d'
	cat <<'EOF'
assert(clear().ok);
for(let f in [KEY,ACCOUNT]){
	files={key:true,account:true};
	bad=f;
	const result=clear();
	assert(!result.ok && result.error=='write' && length(files)==1 && files[f]);
	bad='';
	assert(clear().ok && length(files)==0);
}
EOF
} | ucode -
