#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT


# A resolver address is never a route target. Check both BusyBox formats.
sed -n '/^function is_ipv4(/,/^}/p; /^function is_ipv6(/,/^}/p; /^function lookup_addresses(/,/^}/p' network-diagnostics/rpcd.uc > "$tmp/dns.uc"
cat >> "$tmp/dns.uc" <<'UCODE'
const header = 'Server: 192.0.2.1\nAddress: 192.0.2.1:53\n\n';
assert(!length(keys(lookup_addresses(header))));
const answers = lookup_addresses(header + 'Name: example.org\nAddress: 198.51.100.1\nAddress: 2001:db8::1\n');
assert(answers.ipv4 == '198.51.100.1' && answers.ipv6 == '2001:db8::1');
assert(lookup_addresses('Address 1: 192.0.2.1\nName: example.org\nAddress 1: 198.51.100.2 example.org').ipv4 == '198.51.100.2');
assert(!lookup_addresses('Name: example.org\nAddress: 999.0.0.1').ipv4);
UCODE
ucode "$tmp/dns.uc"

cat > "$tmp/fallback.uc" <<'UCODE'
const resolv = null;
const MAX_OUTPUT = 4096;
function now_ms() { return 1; }
function quote(s) { return s; }
function resolve_records(s) { return null; }
let answer = { exit_code: 0, output: 'Server: 192.0.2.1\nAddress: 192.0.2.1:53\n' };
function run_bounded(cmd, limit) {
	return index(cmd, 'nslookup ') == 0 ? answer : { output: cmd, duration_ms: 1 };
}
UCODE
sed -n '/^function is_ipv4(/,/^}/p; /^function is_ipv6(/,/^}/p; /^function is_hostname(/,/^}/p; /^function validate_target(/,/^}/p; /^function lookup_addresses(/,/^}/p; /^function run_tool(/,/^}/p; /^function quick_dns(/,/^}/p' network-diagnostics/rpcd.uc >> "$tmp/fallback.uc"
cat >> "$tmp/fallback.uc" <<'UCODE'
const host = 'example.org';
assert(!quick_dns(host).ok);
assert(run_tool('route', host, 'auto').error);
answer.output += 'Name: example.org\nAddress 1: 2001:db8::11\nAddress 2: 192.0.2.5\n';
assert(quick_dns(host).ok && length(quick_dns(host).addresses) == 2);
assert(run_tool('route', host, 'ipv6').output == 'ip -6 route get 2001:db8::11 2>&1');
assert(run_tool('route', host, 'ipv4').output == 'ip -4 route get 192.0.2.5 2>&1');
for (let fail in [{ exit_code: 1 }, { timed_out: true }, { error: 'failed' }]) {
	answer = { output: answer.output, exit_code: 0, ...fail };
	assert(!quick_dns(host).ok);
	assert(run_tool('route', host, 'auto').error);
}
UCODE
ucode "$tmp/fallback.uc"
