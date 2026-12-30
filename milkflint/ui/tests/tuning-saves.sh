#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/config" "$tmp/delta"
printf "config defaults\n\toption unrelated 'yes'\n" > "$tmp/config/firewall"
printf "config switch 'sw0'\n" > "$tmp/config/network"
printf "config settings 'wrong'\n" > "$tmp/config/milkflint"
{
	echo "import { cursor } from 'uci';"
	sed -n '/^function save_options(/,/^}/p; /^function save_tuning(/,/^}/p' tuning/rpcd.uc | sed 's/cursor()/cursor(ARGV[0], ARGV[1])/g'
	cat <<'EOF'
assert(save_options('firewall',null,'defaults',{flow_offloading:'1',flow_offloading_hw:'0'}));
assert(save_options('network',null,'globals',{packet_steering:'2'}));
assert(!save_options('milkflint','wrong','tuning',{governor:'test'}));
assert(save_tuning({governor:'test',conntrack_max:'16384'}));
assert(save_tuning({conntrack_max:null}));
const c=cursor(ARGV[0],ARGV[1]);
let count=0;
c.foreach('firewall','defaults',(s)=>{count++;assert(s.unrelated=='yes' && s.flow_offloading=='1' && s.flow_offloading_hw=='0');});
assert(count==1);
c.foreach('network','globals',(s)=>{count++;assert(s.packet_steering=='2');});
assert(count==2);
assert(c.get('milkflint','wrong')=='settings' && c.get('milkflint','wrong','governor')==null);
assert(c.get('milkflint','tuning','governor')=='test' && c.get('milkflint','tuning','conntrack_max')==null);
EOF
} > "$tmp/check.uc"
ucode "$tmp/check.uc" "$tmp/config" "$tmp/delta"
{
	cat <<'EOF'
let fault='',commits=0;
function cursor(){
	return {get:(config,section,opt)=>opt ? '1':'tuning',set:()=>fault!='set',delete:()=>fault!='delete',commit:()=>{commits++;return fault!='commit';}};
}
function tcp_ccs(){return ['cubic'];}
function tcp_cc(){return 'cubic';}
function run(cmd){return 0;}
function mkdir(p,m){}
function writefile(path,text){return length(text)-(fault=='short'?1:0);}
EOF
	sed -n '/^function save_options(/,/^}/p; /^function save_tuning(/,/^}/p; /^function set_tcp_cc(/,/^}/p' tuning/rpcd.uc | sed 's/system(/run(/g'
	cat <<'EOF'
fault='delete';assert(!save_tuning({conntrack_max:null}) && !commits);
fault='set';assert(!set_tcp_cc('cubic') && !commits);
fault='commit';assert(!set_tcp_cc('cubic') && commits==1);
fault='short';assert(!set_tcp_cc('cubic'));
fault='';assert(set_tcp_cc('cubic'));
EOF
} | ucode -
