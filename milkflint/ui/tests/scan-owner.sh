#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# A scan owns the radio from the initial request through watchdog recovery.
cat > "$tmp/scan.uc" <<'UCODE'
let owner = '56 34\n';
function readfile(path) {
	if (path == '/proc/12/cmdline') return '/usr/bin/ucode\x00/usr/libexec/milkflint/radar-scan\x00';
	if (path == '/proc/34/cmdline') return '/bin/sh\x00/usr/libexec/milkflint/radar-scan-watchdog\x0056\x00';
	if (path == '/tmp/milkflint/radar-scan-watchdog') return owner;
	return null;
}
UCODE
sed -n '/^function has_command(/,$p' radar-scan/bin/radar-scan-state.uc | sed 's/^export //' >> "$tmp/scan.uc"
cat >> "$tmp/scan.uc" <<'UCODE'
assert(scan_busy({ state: 'starting', started: time() }));
assert(!scan_busy({ state: 'starting', started: time() - 16 }));
assert(!scan_busy({ state: 'starting', started: time() + 10 }));
assert(!scan_busy({ state: 'done', pid: 12 }));
assert(scan_busy({ state: 'running', pid: 12 }));
assert(!scan_busy({ state: 'running', pid: 34 }));
assert(scan_busy({ state: 'running', pid: 56 }));
assert(!scan_busy({ state: 'running', pid: 78 }));

owner = '78 34\n';
assert(!scan_busy({ state: 'running', pid: 78 }));
const nearby = { state: 'running', started: time() };
assert(nearby_busy(nearby));
assert(!nearby_busy({ ...nearby, pid: 12 }));
assert(!nearby_busy({ ...nearby, started: time() - 121 }));
assert(!nearby_busy({ ...nearby, started: time() + 10 }));
const now = clock(true)[0] * 1000;
assert(nearby_busy({ ...nearby, started: time() - 121, started_ms: now }));
assert(!nearby_busy({ ...nearby, started_ms: now + 50000 }));
UCODE
ucode "$tmp/scan.uc"

# A detached launcher may report success without starting a watchdog.
cat > "$tmp/handshake.uc" <<'UCODE'
let state = { blocks: [ { status: 'waiting' } ], deadline: 100 };
const pid = 123, req = { radio: 'radio1' };
function system(cmd) { return 0; }
function recovering(id) { return false; }
function sleep(ms) {}
function save() { print(sprintf('%J', state)); return true; }
UCODE
sed -n '/^const launched = /,/^}/p' radar-scan/bin/radar-scan >> "$tmp/handshake.uc"
if ucode "$tmp/handshake.uc" > "$tmp/result"; then exit 1; fi
grep -q watchdog "$tmp/result"
grep -q skipped "$tmp/result"
