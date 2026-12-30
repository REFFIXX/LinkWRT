#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

sed -n '/^function manual_server(/,/^}/p' dns/bin/dns-path.uc > "$tmp/probe.uc"
cat >> "$tmp/probe.uc" <<'UCODE'
assert(manual_server('127.0.0.1').port == 53);
assert(manual_server('192.0.2.1#65535').port == 65535);
for (let s in [ '256.0.0.1', '1.2.3', '1.2.3.04', '1.2.3.4#', '1.2.3.4#0', '1.2.3.4#65536', '1.2.3.4#1#2' ])
	assert(manual_server(s) == null);
UCODE
ucode "$tmp/probe.uc"
