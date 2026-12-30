#!/bin/sh
# Exercise the packaged handlers in a temporary directory. Never use live profiles.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/vpn"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cat > "$dir/test.uc" <<'UCODE'
'use strict';
import { readfile, writefile, stat, lsdir } from 'fs';
const dir = ARGV[0], file = dir + '/vpn-profiles.json';
let code = replace(readfile('rpcd.uc'), "'/etc/milkflint'", sprintf('%J',dir));
assert(index(code, '/etc/milkflint') < 0);
code = replace(code, "system([ 'logger',", "system([ 'true',");
const rpc = loadstring(code)()['milkflint.vpn'];
const read = rpc.profiles.call;
const item = {id:'one',name:'One'};
function save() { return rpc.set_profiles.call({args:{active:'one',profiles:[item]}}); }
assert(length(read().profiles)==0);
let many=[];
for(let i=0;i<33;i++) push(many,{id:`p${i}`,name:'More'});
for(let group in [[item,item],[item, {id:'two',name:''}],many]) {
	const text = sprintf('%J',{profiles:group});
	writefile(file,text);
	assert(read().error=='read' && save().error=='read' && readfile(file)==text);
}
writefile(file,'{');
assert(length(read().profiles)==0 && readfile(file+'.damaged')=='{');
assert(save().active=='one');
assert((stat(file).mode & 0777)==0600 && read().profiles[0].name=='One');
const before=readfile(file);
const denied = loadstring(replace(code,"system([ 'fsync', tmp ])","1"))()['milkflint.vpn'];
assert(denied.set_profiles.call({args:{active:'',profiles:[]}}).error=='write');
assert(readfile(file)==before);
assert(length(filter(lsdir(dir),(x)=>index(x,'.vpn.')==0))==0);
UCODE
ucode "$dir/test.uc" "$dir"
