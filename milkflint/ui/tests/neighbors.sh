#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/neighbors.uc" <<'UCODE'
const wifi = 'aa:00:00:00:00:01', wired = 'b2:00:00:00:00:02', unknown = 'cc:00:00:00:00:03';
const staticMac = '02:00:00:00:00:04';
let entries = [
	{ dev: 'wifi', master: 'br-lan', lladdr: uc(wifi) },
	{ dev: 'lan1', lladdr: wired },
	{ dev: 'lan2', master: 'br-lan', lladdr: wifi, state: 0x80 },
	{ dev: 'lan3', master: 'br-guest', lladdr: wifi },
	{ dev: 'lan4', master: 'br-lan', lladdr: '01:00:5e:00:00:01' },
	{ dev: 'lan5', master: 'br-lan', lladdr: staticMac },
	{ dev: 'wifi', master: 'br-lan', lladdr: '02:00:00:00:00:05' }
];
function access(path) { return path == '/sys/class/net/wifi/phy80211' || path == '/sys/class/net/br-lan/bridge'; }
function realpath(p) { return p == '/sys/class/net/lan1/master' ? '/sys/class/net/br-lan' : null; }
const rtnl = {
	const: { AF_BRIDGE: 7, AF_INET: 2 },
	request: function(cmd, flags, args) {
		return args.family == 7 ? entries : map([wifi, wired, unknown], (mac, i) => ({ dev: 'br-lan', dst: '192.0.2.' + (i + 1), lladdr: mac, state: 4 }));
	}
};
const methods = {
UCODE
sed -n '/^[[:space:]]*neighbors: {$/,/^	},$/p' ../rpcd.uc >> "$tmp/neighbors.uc"
cat >> "$tmp/neighbors.uc" <<'UCODE'
};
const rows = methods.neighbors.call().neighbors;
assert(rows[0].wireless === true && rows[0].port == 'wifi');
assert(rows[1].wireless === false && rows[1].port == 'lan1');
assert(rows[2].bridge && rows[2].port == null);
// Only a unicast device on a wired port can be added from the bridge table alone.
assert(length(rows) == 4 && rows[3].mac == staticMac && rows[3].ip == '' && rows[3].port == 'lan5');
entries = [];
assert(methods.neighbors.call().neighbors[0].bridge);
entries = null;
assert(!methods.neighbors.call().neighbors[0].bridge);
UCODE
ucode "$tmp/neighbors.uc"
