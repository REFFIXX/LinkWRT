#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/mode.uc" <<'UCODE'
const DIR = '/fixture', COPY = DIR + '/before';
const SAVED = 'milkflint_router';
const db = {
	network: {
		lan: { '.type': 'interface', device: 'br-lan', proto: 'static', ipaddr: '192.168.1.1/24' },
		bridge: { '.type': 'device', name: 'br-lan', ports: [ 'lan3' ] },
		guest: { '.type': 'interface', proto: 'static' },
		lab: { '.type': 'interface', proto: 'static' },
		isp: { '.type': 'device', type: '8021q', name: 'isp', ifname: 'lan2', vid: '100' },
		wan: { '.type': 'interface', proto: 'pppoe', device: 'isp' },
		wan6: { '.type': 'interface', proto: 'dhcpv6', device: '@wan' }
	},
	sqm: {
		internet: { '.type': 'queue', enabled: '1', interface: 'pppoe-wan' },
		tag: { '.type': 'queue', enabled: '1', interface: 'isp' },
		vpn: { '.type': 'queue', enabled: '1', interface: 'wg_out' },
		guest: { '.type': 'queue', enabled: '1', interface: 'br-guest' },
		iptv: { '.type': 'queue', enabled: '1', interface: 'lan2.222' },
		disabled: { '.type': 'queue', enabled: '0', interface: 'lan2' }
	},
	firewall: { defaults: { '.type': 'defaults', flow_offloading_hw: '1' } },
	dhcp: {
		lan: { '.type': 'dhcp', ignore: '0' },
		visitors: { '.type': 'dhcp', interface: 'guest', ra: 'server', leasetime: '1h' },
		lab: { '.type': 'dhcp', ignore: '0', dhcpv6: 'server' },
		ignored: { '.type': 'dhcp', interface: 'guest', ignore: '1' },
		wan6: { '.type': 'dhcp', master: '1', ra: 'relay' }
	},
	milkflint: {}, milkflint_router: {}, wireless: {}, upnpd: {}
};
const c = {
	get: (cfg, s, k) => db[cfg][s]?.[k ?? '.type'],
	get_all: (cfg, s) => db[cfg][s],
	foreach: (cfg, t, cb) => {
		for (let s, opts in db[cfg])
			if (opts['.type'] == t)
				cb({ ...opts, '.name': s });
	},
	set: (cfg, s, k, v) => {
		if (v == null) db[cfg][s] = { '.type': k };
		else db[cfg][s][k] = type(v) == 'array' ? [...v] : v;
	},
	'delete': (cfg, s, k) => {
		if (k == null) delete db[cfg][s];
		else if (db[cfg][s]) delete db[cfg][s][k];
	},
	commit: () => true
};
function cursor() { return c; }
let missing = null, removed = [], applied = 0, protected_file = false;
function chmod(path, mode) { protected_file = path == '/etc/config/' + SAVED && mode == 0o600; return protected_file; }
function access(path) { return index(path, '/sys/') != 0 && (path == COPY + '/upnpd.absent' || (!match(path, /[.]absent$/) && path != missing)); }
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
echo 'let st = {}; function log() {}' >> "$tmp/mode.uc"
{
	sed -n '/^export function wan_device_info/,$p' mode/bin/mode-ports.uc | sed 's/^export //'
	sed -n '/^const CONFIGS =/p; /^const LAN_ADDRESSING =/p; /^const as_list =/p; /^function count_custom_vlans(/,/^function services_on(/p' mode/bin/mode-switch |
		sed -e '/^function services_on(/d' -e 's/system(/fake_command(/g'
} >> "$tmp/mode.uc"
cat >> "$tmp/mode.uc" <<'UCODE'
assert(wan_port(c) == 'lan2');
assert(to_ap({ proto: 'dhcp', bridge_offload: true }) == null && protected_file);
assert(wan_port(c) == 'lan2' && join(' ', db.network.bridge.ports) == 'lan3 lan2');
assert(db.sqm.internet.enabled == '0' && db.sqm.tag.enabled == '0');
assert(db.sqm.vpn.enabled == '1' && db.sqm.guest.enabled == '1' && db.sqm.iptv.enabled == '1');
assert(db.firewall.defaults.flow_offloading_bridge == '1');
assert(db.dhcp.visitors.ignore == '1' && db.dhcp.visitors.ra == 'disabled');
assert(db.dhcp.lab.ignore == '1' && db.dhcp.lab.dhcpv6 == 'disabled');
assert(db.dhcp.ignored.ra == null && db.dhcp.wan6.ra == 'relay');
db.dhcp.visitors.leasetime = '2h';
delete db.network.lab;
assert(to_router() == null);
assert(db.dhcp.visitors.ignore == null && db.dhcp.visitors.ra == 'server' && db.dhcp.visitors.ndp == null);
assert(db.dhcp.visitors.leasetime == '2h' && db.dhcp.lab.ignore == '1');
assert(db.milkflint_router.pool_visitors == null && db.milkflint_router.pool_lab == null);
assert(join(' ', db.network.bridge.ports) == 'lan3' && db.network.wan.device == 'isp');
assert(db.sqm.internet.enabled == '1' && db.sqm.tag.enabled == '1' && db.sqm.disabled.enabled == '0');
assert(db.firewall.defaults.flow_offloading_hw == '0' && db.firewall.defaults.flow_offloading_bridge == null);
db.network.wan.device = 'sfp.300';
db.network.wan.proto = 'dhcp';
assert(wan_port(c) == 'sfp' && !length(wan_queues(c, 'sfp')));
db.network.wan.device = 'sfp.300';
db.sqm.tag.interface = 'isp';
db.firewall.defaults.flow_offloading_hw = '1';
assert(to_ap({ proto: 'dhcp' }) == null && to_router() == null);
assert(db.firewall.defaults.flow_offloading_hw == '1');
db.network.wan.device = 'br-lan';
assert(wan_port(c) == null);
delete db.network.wan.device;
assert(wan_port(c) == 'wan');
missing = '/etc/config/' + SAVED;
writefile = () => null;
assert(to_ap({ proto: 'dhcp' }) == 'backup failed');
missing = null;
const protect = chmod;
chmod = () => false;
assert(to_ap({ proto: 'dhcp' }) == 'backup failed');
chmod = protect;
c.commit = () => false;
assert(to_ap({ proto: 'dhcp' }) == 'save failed');
assert(to_router() == 'save failed');
UCODE
ucode "$tmp/mode.uc"
echo 'Mode, DHCP and WAN queue checks passed'
