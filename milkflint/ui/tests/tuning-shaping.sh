#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
let sqm=[], limits=[];
function cursor(){return {foreach:(config,kind,fn)=>{for(let row in (kind=='queue'?sqm:limits))fn(row);}};}
EOF
	sed -n '/^function shaping_on(/,/^}/p' tuning/rpcd.uc
	sed -n '/^function limits_on(/,/^}/p' sqm/rpcd.uc
	cat <<'EOF'
assert(!shaping_on() && !limits_on());
limits=[{down:'0',up:''},{}];
assert(!shaping_on() && !limits_on());
limits=[{up:'20000'}];
assert(shaping_on() && limits_on());
limits=[{down:'1024',up:'0'}];
assert(shaping_on() && limits_on());
limits=[];
sqm=[{interface:'wg_out',enabled:'1'}];
assert(shaping_on() && !limits_on());
sqm=[{enabled:'0'}];
assert(!shaping_on());
EOF
} | ucode -
