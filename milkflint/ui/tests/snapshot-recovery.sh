#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
import { lsdir,lstat,mkdtemp,readfile,writefile } from 'fs';
import * as fs from 'fs';
const root=ARGV[0], config=root+'/config', original=root+'/previous', next=root+'/next';
const put=(dir,name,value)=>writefile(dir+'/'+name,value);
const get=(dir,name)=>readfile(dir+'/'+name);
let failAt=0, moves=0;
function move(a,b){moves++;return moves==failAt?false:fs.rename(a,b);}
EOF
	sed -n '/^function replace_settings(/,/^}/p' backup-reset/rpcd.uc | sed "s|/etc/config|$tmp/config|g; s/rename(/move(/g"
	cat <<'EOF'
put(config,'first','old');put(config,'with spaces','was');put(config,'extra','only in old');
put(next,'first','updated');put(next,'with spaces','new');
assert(system(['cp','-a',config,original])==0);
failAt=2;assert(!replace_settings(next,false));
moves=0;assert(!replace_settings(original,true));
assert(get(original,'first')=='old' && get(original,'with spaces')=='was' && get(original,'extra')=='only in old');
assert(system(['rm','-f',original+'.entry'])==0);
failAt=0;
assert(replace_settings(original,true));
assert(get(config,'first')=='old' && get(config,'with spaces')=='was' && get(config,'extra')=='only in old');
put(next,'first','updated');put(next,'with spaces','new');
assert(replace_settings(next,false));
assert(get(config,'first')=='updated' && get(config,'with spaces')=='new' && get(config,'extra')==null);
EOF
} >"$tmp/check.uc"
mkdir "$tmp/config" "$tmp/next"
ucode "$tmp/check.uc" "$tmp"
