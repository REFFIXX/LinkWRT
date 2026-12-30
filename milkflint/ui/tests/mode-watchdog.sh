#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/mode.uc" <<'UCODE'
const DIR = '/fixture', COPY = DIR + '/before';
const SAVED = 'milkflint_router';
let missing = null, removed = [], applied = 0, protected_file = false;
function chmod(path, mode) { protected_file = path == '/etc/config/' + SAVED && mode == 0o600; return protected_file; }
function access(path) { return path == COPY + '/upnpd.absent' || (!match(path, /[.]absent$/) && path != missing); }
function unlink(path) { push(removed, path); return true; }
function apply() { applied++; }
function readfile(path) {
	if (path == '/etc/board.json') return '{"network":{"wan":{"device":"wan"}}}';
	if (path == '/proc/25/cmdline') return '/usr/bin/ucode\x00/usr/libexec/milkflint/mode-switch\x00';
	if (path == '/proc/51/cmdline') return '/bin/sh\x00/usr/libexec/milkflint/mode-switch-watchdog\x0042\x00';
	if (path == DIR + '/mode-watchdog') return '42 51\n';
	return null;
}
function mkdir() { return true; }
let fail = true, complete = false;
function rename(from, to) { assert(from == to + '.milkflint-tmp'); return true; }
function fake_command(args) { return type(args) == 'array' && args[0] == 'cp' && fail ? 1 : 0; }
function writefile(path, text) { complete = path == COPY + '/.complete'; return length(text); }
UCODE
{
	sed -n '/^const CONFIGS =/p; /^function copy_configs(/,/^}/p; /^function put_back(/,/^}/p' mode/bin/mode-switch |
		sed -e 's/system(/fake_command(/g'
	sed -n '/^function alive(/,/^}/p; /^function switching(/,/^}/p' mode/rpcd.uc
} >> "$tmp/mode.uc"
cat >> "$tmp/mode.uc" <<'UCODE'
assert(switching({ state: 'switching', started: time() }));
assert(!switching({ state: 'switching', started: time() - 11 }));
assert(!switching({ state: 'switching', started: time() + 100 }));
assert(switching({ state: 'switching', pid: 25 }));
assert(switching({ state: 'switching', pid: 42 }));
assert(!switching({ state: 'switching', pid: 43 }));
assert(!switching({ state: 'done', pid: 25 }));
assert(!copy_configs() && !complete);
assert(!put_back() && applied == 1);
assert(join(' ', filter(removed, (name) => !match(name, /[.]milkflint-tmp$/))) == '/etc/config/upnpd');
assert(length(removed) == length(CONFIGS));
fail = false;
assert(copy_configs() && complete);
assert(put_back() && applied == 2);
UCODE
ucode "$tmp/mode.uc"
echo 'Mode backup and watchdog checks passed'
