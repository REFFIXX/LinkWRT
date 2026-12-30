#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT


for kind in nearby radar; do
	cat > "$tmp/save.uc" <<'UCODE'
const STATE = 'scan.json';
let full = true, moved = false, ok = false;
function writefile(path, text) { return full ? length(text) - 1 : length(text); }
function rename(from, to) { moved = true; return ok; }
UCODE
	if [ "$kind" = radar ]; then
		sed -n '/^export function save_scan(/,/^}/p' radar-scan/bin/radar-scan-state.uc |
			sed 's/^export function save_scan/function save_state/' >> "$tmp/save.uc"
	else
		sed -n '/^function save_state(/,/^}/p' wifi-scan/rpcd.uc >> "$tmp/save.uc"
	fi
	cat >> "$tmp/save.uc" <<'UCODE'
const s = { state: 'running', name: 'Küche' };
assert(!save_state(s) && !moved);
full = false;
assert(!save_state(s) && moved);
ok = true;
assert(save_state(s));
UCODE
	ucode "$tmp/save.uc"
done
