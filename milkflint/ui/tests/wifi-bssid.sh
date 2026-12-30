#!/bin/sh
set -eu
cd "$(dirname "$0")/../../.."
{
	cat <<'EOF'
let primary, addresses, mask;
const fs = { readfile: function(name) {
	switch (split(name, '/')[-1]) {
	case 'macaddress': return primary;
	case 'addresses': return join('\n', addresses);
	case 'address_mask': return mask;
	}
} };
EOF
	sed -n '/^function address_bytes(/,/^export function prepare(/p' package/network/config/wifi-scripts/files-ucode/usr/share/ucode/wifi/iface.uc | sed '$d'
	cat <<'EOF'
function valid_bssid(mac, base, list, bits, radio) {
	primary = base;
	addresses = list;
	mask = bits;
	return radio_answers('phy0', mac, radio == null ? null : ''+radio);
}
primary = '10:11:22:33:44:55';
let bands = [ primary, '10:11:22:33:44:56', '10:11:22:33:44:57' ];
let zero = '00:00:00:00:00:00';

assert(valid_bssid(primary, primary, bands, zero, 0));
assert(valid_bssid(bands[1], primary, bands, zero, 1));
assert(valid_bssid('16:11:22:33:44:56', primary, bands, zero, 1));
assert(!valid_bssid('92:11:22:33:44:56', primary, bands, zero, 1));
assert(!valid_bssid(bands[1], primary, bands, zero, 0));
assert(!valid_bssid(primary, primary, bands, zero, 2));
assert(!valid_bssid('random', primary, bands, zero, 1));
assert(!valid_bssid('02:11:22:33:AA:56', primary, bands, zero, 1));
assert(!valid_bssid('13:11:22:33:44:56', primary, bands, zero, 1));
assert(valid_bssid(primary, primary, [primary, bands[1], bands[1]], zero, 1));
assert(valid_bssid(bands[2], primary, bands, zero, null));
assert(valid_bssid('10:11:22:33:44:5f', primary, bands, '00:00:00:00:00:0f', 2));
assert(!valid_bssid('10:11:22:33:44:6f', primary, bands, '00:00:00:00:00:0f', 2));

assert(!valid_bssid('11:11:22:33:44:55', primary, bands, '01:00:00:00:00:00', 0));
assert(valid_bssid(primary, primary, bands, '01:00:00:00:00:00', 0));
EOF
} | ucode -
