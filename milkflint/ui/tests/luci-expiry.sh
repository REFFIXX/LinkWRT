#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/luci-access"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
for addon in 0 1; do
	{
		cat <<'EOF'
'use strict';
import { open } from 'fs';
const addon=ARGV[1]=='1';
let run=0, stamp=100, failTimer=false, failWrite='', failPage=false, restarts=0;
let store={access:'0',start:'milkflint',ucode_prefix:['/other=other']};
function access(name,mode){return addon;}
function time(){return stamp;}
function cursor(){
	const next={...store};
	return {
		get:(p,s,k)=> k==null ? s : next[k],
		set:(p,s,k,v)=>{next[k]=v;return true;},
		delete:(p,s,k)=>{delete next[k];return true;},
		commit:(p)=>{if (failWrite==p) return false;store=next;return true;}
	};
}
function system(cmd) {
	if(type(cmd)=='string'){restarts++;return 0;}
	if(cmd[1]=='start'){run++;return failTimer ? 1:0;}
	assert(cmd[1]=='apply' && addon);
	if(failPage) return 1;
	store.index_page=store.start=='luci' ? 'index.html' : 'milkflint.html index.html';
	store.ucode_prefix=['/other=other'];
	if(store.start!='luci' && store.access!='1')
		push(store.ucode_prefix,'/cgi-bin/luci=/usr/share/milkflint/luci-closed.uc');
	return 0;
}
EOF
		sed -n '/^const PREFIX/,$p' bin/luci-access.uc | sed "s/^export //;s|/var/lock/milkflint-luci.lock|$dir/lock|"
		cat <<'EOF'
if(addon) assert(set_access(false,null,null,'milkflint'));
assert(!status().enabled && !status().prefix);
failTimer=true;
assert(!set_access(true,130) && !status().enabled && !status().prefix);
failTimer=false;
assert(set_access(true,130) && status().prefix && status().until==130);
assert(set_access(false,null,130) && status().enabled);
stamp=131;
assert(status().expired && set_access(true,500));
assert(set_access(false,null,130) && status().until==500 && status().prefix);
failWrite='milkflint';
assert(!set_access(true,600) && status().until==500);
failWrite='';
stamp=501;
if(addon) failPage=true;
else failWrite='uhttpd';
assert(!set_access(false,null,500) && status().enabled && status().until==500);
failPage=false;
failWrite='';
assert(set_access(false,null,500) && !status().enabled && !status().prefix);
assert(set_access(true,null) && status().enabled && status().until==null);
assert(set_access(false,null,500) && status().enabled);
assert(set_access(false,null) && !status().prefix);
assert(index(store.ucode_prefix,'/other=other')>=0 && run>1 && restarts>0);
assert(set_access(false,null,null,'luci')==addon);
if(addon) assert(status().start=='luci' && status().prefix);
EOF
	} > "$dir/check.uc"
	ucode "$dir/check.uc" "$dir" "$addon"
done
{
	cat <<'EOF'
let attempts=0, now=0;
function sleep(ms){assert(ms>0 && ms<=30000);now=now==0 ? 180 : now+ms/1000;}
function status(){return {enabled:true,until:120,now,expired:now>=120};}
function set_access(on,value,expected){assert(!on && expected==120); attempts++;return attempts==2;}
EOF
	sed -n '/^const deadline/,$p' bin/luci-expiry
	echo 'assert(attempts==2 && now==190);'
} > "$dir/wake.uc"
ucode "$dir/wake.uc" 120
