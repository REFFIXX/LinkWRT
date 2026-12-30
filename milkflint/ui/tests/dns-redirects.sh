#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

sed -n '/^export function dns_intercept(/,/^};/p' content-filtering/bin/content-filter.uc | sed 's/^export //' > "$tmp/filter-zones.uc"
cat >> "$tmp/filter-zones.uc" <<'UCODE'
const agh = { installed: () => true, read_state: () => ({}) };
const zones = [ { name: 'lan' }, { name: 'guest2', enabled: '0' }, { name: 'wg_in' } ];
const lan = { '.name': 'milkflint_dns_intercept', src: 'lan', target: 'DNAT', proto: 'tcp udp', src_dport: '53' };
const rules = [ lan ];
const cf = { dns_intercept, as_list: (v) => v ?? [] };
function cursor() {
	return { get: () => '1', foreach: (config, type, cb) => {
		if (config == 'firewall') for (let s in (type == 'zone' ? zones : rules)) cb(s);
	} };
}
UCODE
sed -n '/^function adguard_readiness(/,/^}/p' content-filtering/rpcd.uc >> "$tmp/filter-zones.uc"
cat >> "$tmp/filter-zones.uc" <<'UCODE'
assert(!adguard_readiness().intercept);
push(rules, { ...lan, '.name': 'milkflint_dns_intercept_wg_in', src: 'wg_in', proto: [ 'tcp', 'udp' ] });
assert(adguard_readiness().intercept);
rules[1].src_dport = '5353';
assert(!adguard_readiness().intercept);
zones[2].enabled = '0';
assert(adguard_readiness().intercept);
rules[0].src_ip = [ '192.0.2.2' ];
assert(!adguard_readiness().intercept);
delete rules[0].src_ip;
rules[0].dest_ip = '192.0.2.1';
assert(!adguard_readiness().intercept);
UCODE
ucode "$tmp/filter-zones.uc"
