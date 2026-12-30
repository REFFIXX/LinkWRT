#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
const IMAGE='sample';
let removed=false, present=true, stops=0;
function unlink(path){return removed;}
function stat(path){return present ? {}:null;}
function stop_fetch(){stops++;}
const rpc={
EOF
	sed -n '/^[[:space:]]*discard: {$/,/^		}$/p' upgrade/rpcd.uc
	cat <<'EOF'
};
assert(!rpc.discard.call().discarded);
present=false;
assert(rpc.discard.call().discarded);
present=true;removed=true;
assert(rpc.discard.call().discarded && stops==3);
EOF
} | ucode -
