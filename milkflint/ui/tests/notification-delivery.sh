#!/bin/sh
# Real validation and RPC logic, with an in-memory destination and no network access.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/notifications"
{
	echo "'use strict';"
	sed -n '/^export const ALERTS/p; /^export function defaults(/,/^};/p; /^export function valid(/,/^};/p' bin/notifications.uc | sed 's/^export //'
	echo 'const n={defaults,valid};'
	cat <<'EOF'
const base = n.defaults();
assert(n.valid(base), 'default settings must be valid');

for (let server in [ 'http://127.0.0.1:8080/cgi-bin', 'https://ntfy.sh', 'http://test.example:65535/base/' ])
	assert(n.valid({ ...base, server, enabled: true, topic: 'new_router' }), server);

for (let server in [
	'https://test.invalid:0', 'https://test.invalid:65536', 'https://test.invalid:99999999999',
	'file:///etc/none', 'https://test.invalid?x', 'https://test.invalid\nbad'
])
	assert(!n.valid({ ...base, server }), 'accepted invalid server URL: ' + server);

for (let topic in [ 'bad/topic', 'bad space', 'bad\ntopic', 'bad' + chr(0) + 'topic' ])
	assert(!n.valid({ ...base, topic }), 'accepted invalid topic: ' + topic);
assert(!n.valid({ ...base, enabled: true }), 'enabled notifications without a topic');
assert(!n.valid({ ...base, token: 'value' + chr(10) }), 'accepted a line break in a token');
print('Notification settings passed\n');

let saves=0, tests=0;
const notify={
	ALERTS, valid,
	load: () => ({ ...base, topic:'alerts', token:'fixture' }),
	save: (c) => { saves++; return true; },
	publish: (c) => { tests++; return true; }
};
function handlers() {
EOF
	sed -n '/^function connection/,$p' rpcd.uc
	cat <<'EOF'
}
const rpc=handlers()['milkflint.notifications'];
assert(rpc.test.call({args:{}}).sent);
for (let method in ['test','set']) {
	const args={...base,topic:'alerts',server:base.server+'/new/path',token_set:false};
	assert(rpc[method].call({args}).error);
	assert(rpc[method].call({args:{...args,server:'https://example.org'}}).error);
	assert(rpc[method].call({args:{...args,server:base.server,topic:'bad/topic'}}).error);
	assert(rpc[method].call({args:{...args,server:base.server,topic:'alerts\n'}}).error);
	assert(!rpc[method].call({args:{...args,token_set:true,token:''}}).error);
	assert(!rpc[method].call({args:{...args,token_set:true,token:'replacement'}}).error);
}
assert(saves==2 && tests==3);
EOF
} | ucode -

{
	cat <<'EOF'
let fault='', sends=0, saved=0;
const CONFIG='/test';
function valid(c){ return true; }
function mkdir(p,m) { return true; }
function chmod(p,m) { return true; }
function mkdtemp(p){ return '/tmp/mock'; }
function unlink(p){}
function rmdir(p){}
function open(p,m,mode){
	const name=split(p,'/')[3];
	return {write:(s)=>length(s)-(name==fault ? 1 : 0),close:()=>name+'.close'!=fault};
}
function rename(a,b){ saved++; return true; }
function system(cmd){
	if(cmd[0]=='curl') sends++;
	return cmd[0]=='fsync' && fault=='sync' ? 1 : 0;
}
EOF
	sed -n '/^export function save(/,/^};/p; /^function quote(/,/^}/p; /^export function publish(/,/^};/p' bin/notifications.uc | sed 's/^export //'
	cat <<'EOF'
const c={server:'https://example.org/x/y',topic:'alerts'};
for(let f in ['request.curl','request.body','request.curl.close','request.body.close']){
	fault=f;
	assert(!publish(c,'title','body') && sends==0);
}
for(let f in ['settings.json','settings.json.close','sync']){
	fault=f;
	assert(!save(c) && saved==0);
}
fault='';
assert(save(c) && saved==1);
assert(publish(c,'title','body') && sends==1);
EOF
} | ucode -
