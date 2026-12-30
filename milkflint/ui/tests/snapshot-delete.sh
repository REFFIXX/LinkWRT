#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
let fault='', indexes=0;
function safe_id(id){return true;}
function unlink(file){return fault!='unlink';}
function snap_path(id){return id;}
function list_snapshots(){return [{id:'one'},{id:'two'}];}
function write_index(items){indexes++;return fault!='index';}
EOF
	sed -n '/^function delete_snapshot(/,/^}/p' backup-reset/rpcd.uc
	cat <<'EOF'
fault='unlink';assert(index(delete_snapshot('one').error,'delete')>=0 && !indexes);
fault='index';assert(index(delete_snapshot('one').error,'update')>=0 && indexes==1);
fault='';const result=delete_snapshot('one');
assert(result.ok && length(result.snapshots)==1 && result.snapshots[0].id=='two');
EOF
} | ucode -
