#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
let db={
	network:{wan:{device:'isp',proto:'pppoe'},lan:{device:'br-lan'},tag:{'.type':'device',name:'isp',type:'8021q',ifname:'lan2'}},
	sqm:{internet:{'.type':'queue',enabled:'1',interface:'pppoe-wan'},tag:{'.type':'queue',enabled:'1',interface:'isp'}}
};
function readfile(p){return '{}';}
function access(p){return false;}
const c={
	get:(cfg,s,k)=>db[cfg]?.[s]?.[k],
	foreach:(cfg,t,cb)=>{ for(let name, item in db[cfg]) if(item['.type']==t) cb({...item,'.name':name}); }
};
EOF
	sed -n '/^export function wan_device_info/,$p' mode/bin/mode-ports.uc | sed 's/^export //'
	cat <<'EOF'
assert(wan_port(c) == 'lan2');
assert(wan_diagnostics(c).port == 'lan2' && wan_diagnostics(c).upload == 'pppoe-wan');
assert(wan_diagnostics(c).download == 'ifb4pppoe-wan');
db.sqm.internet.enabled = '0';
assert(wan_diagnostics(c).upload == 'isp' && wan_diagnostics(c).download == 'ifb4isp');
db.sqm.internet.enabled = '1';
db.network.wan.device = 'sfp.300';
db.network.wan.proto = 'dhcp';
assert(wan_port(c) == 'sfp' && !length(wan_queues(c, 'sfp')));
assert(wan_diagnostics(c).upload == 'sfp');
db.network.wan.device = 'uplink01.3333';
db.sqm.tag.interface = 'uplink01.3333';
assert(wan_diagnostics(c).port == 'uplink01' && wan_diagnostics(c).download == 'ifb4uplink01.33');
db.network.wan.device = 'bad;name';
db.sqm.tag.interface = 'bad;name';
assert(wan_diagnostics(c).port == 'wan' && wan_diagnostics(c).upload == 'wan');
assert(wan_diagnostics(c,'eth1').port=='eth1');
EOF
} | ucode -
for helper in logs/bin/logs-keeper test-bench/bin/bench-runner; do
	{
		echo "const UPLOAD='pppoe-wan', IFB='ifb4pppoe-wan';"
		sed -n '/^function cake_now(/,/^}/p' "$helper"
		cat <<'EOF'
const q='[{"kind":"cake","root":true,"handle":"1:","bytes":42}]';
const now=cake_now({wan:q,'pppoe-wan':q,'ifb4pppoe-wan':q});
const queues=now.q ?? now;
assert(length(queues)==2 && queues['pppoe-wan 1:'] && queues['ifb4pppoe-wan 1:']);
EOF
	} | ucode -
done
