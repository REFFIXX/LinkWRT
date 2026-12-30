#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
const SNAP_DIR='fixture', SNAP_INDEX='fixture/index.json', MAX_BACKUP_SIZE=20;
let fault='', swaps=0, drops=0;
function ensure_snap_dir(){return fault!='dir';}
function writefile(path,text){return length(text)-(fault=='short'?1:0);}
function chmod(path,mode){return fault!='chmod';}
function run(cmd){return fault=='sync'?1:0;}
function rename(a,b){swaps++;return fault!='rename';}
function unlink(path){drops++;}
function read_index(){return [null,'bad',{id:'bad'},{id:'1234567890-abcd',created:'bad',label:1},{id:'1234567890-abcd'},{id:'1234567890-def0'}];}
function lstat(path){return {type:index(path,'def0')>=0?'link':'file',size:24};}
EOF
	sed -n '/^function write_index(/,/^}/p; /^function safe_id(/,/^}/p; /^function snap_path(/,/^}/p; /^function list_snapshots(/,/^}/p; /^function backup_error(/,/^}/p; /^function snapshot_error(/,/^}/p' backup-reset/rpcd.uc | sed 's/system(/run(/g'
	cat <<'EOF'
for (let problem in ['dir','short','chmod','sync','rename']) {
	fault=problem;
	assert(!write_index([]));
}
assert(swaps==1 && drops==4);
fault='';
assert(write_index([]) && swaps==2);
const list=list_snapshots();
assert(length(list)==1 && list[0].label=='Snapshot' && list[0].created==1234567890);
assert(snapshot_error('large').error);
assert(snapshot_error('def0').error);
EOF
} | ucode -
