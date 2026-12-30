#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat >"$tmp/ports.uc" <<'EOF'
import { readfile } from 'fs';
import { ports } from './device-describe.uc';
const board={model:{id:'glinet,gl-be14000'},network:{wan:{device:'wan'}}};
const live={wan:{physical:true,max:1000}};
const own=json(readfile(ARGV[0]));
const known=ports(board,live,own);
assert(length(known)==10 && known[0].label=='SFP+' && known[0].present===false);
assert(known[1].role=='wan' && known[1].max==10000 && known[1].present);
assert(length(filter(known,(p)=>p.present))==1);
board.model.id='other';
assert(length(ports(board,live,own))==1);
assert(ports(board,live,null)[0].max==1000);
EOF
cp device/bin/device-describe.uc "$tmp/"
ucode "$tmp/ports.uc" ../boards/glinet,gl-be14000.json
