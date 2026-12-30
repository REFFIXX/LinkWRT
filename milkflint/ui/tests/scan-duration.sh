#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

sed -n '/^function scan_result(/,/^}/p' radar-scan/bin/radar-scan > "$tmp/scan.uc"
cat >> "$tmp/scan.uc" <<'UCODE'
assert(scan_result({ elapsed: 60 }, 60, 'channel changed', false) == 'lost');
assert(scan_result({ elapsed: 60 }, 60, null, false) == 'clear');
assert(scan_result({ elapsed: 60 }, 60, null, true) == 'stopped');
assert(scan_result({ elapsed: 10 }, 60, null, false) == 'stopped');
assert(scan_result({ elapsed: 60, heard_after: 12 }, 60, 'driver reloaded', false) == 'radar');
UCODE
ucode "$tmp/scan.uc"
