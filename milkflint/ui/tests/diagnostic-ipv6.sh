#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT


sed -n '/^function is_ipv6(/,/^}/p' network-diagnostics/rpcd.uc > "$tmp/check.uc"
cat >> "$tmp/check.uc" <<'UCODE'
for (let ip in [ '::', '::1', '2001:db8::1', '::ffff:192.0.2.5', '2001:db8:0:1:2:3:4:5' ])
	assert(is_ipv6(ip), ip);
for (let ip in [ '1:2:3', '12345::', '1::2::3', '::ffff:999.2.3.4', '::1/64', '::1%lo', '192.0.2.1' ])
	assert(!is_ipv6(ip), ip);
UCODE
ucode "$tmp/check.uc"
