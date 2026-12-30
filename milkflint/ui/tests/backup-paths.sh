#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
let extra='';
function run(cmd){return 0;}
function popen(cmd,mode){
	assert(index(cmd,'2>&1')>=0);
	return {read:(mode)=>'./etc/config/network\n'+extra,close:()=>0};
}
EOF
	sed -n '/^function backup_error(/,/^}/p' backup-reset/rpcd.uc | sed 's/system(/run(/g'
	cat <<'EOF'
for(let name in ['/etc/example','../example','some/path/../file','folder/..',"tar: removing leading '/' from member names","tar: removing leading '../' from member names"]) {
	extra=name;
	assert(backup_error('archive')!=null);
}
for (let name in ['root/my file','./etc/config/a..b','etc/config/network','etc/something']) {
	extra=name;
	assert(backup_error('archive')==null);
}
EOF
} | ucode -
