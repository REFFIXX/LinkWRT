#!/bin/sh
# Exercise the packaged migration and rule generator without touching UCI or nft.
set -eu
cd "$(dirname "$0")/../../../package/milkflint"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
source_uc=milkflint-ui/files/features/banip/bin/banip.uc
{
	echo "'use strict';"
	sed -n '/^export function as_list(/,/^};/p; /^export function wireguard_ports(/,/^};/p; /^export function sync_wireguard(/,/^};/p' "$source_uc" |
		sed 's/^export //'
} > "$tmp/test.uc"
cat >> "$tmp/test.uc" <<'UCODE'
let state = {}, commits = 0;
const interfaces = [
	{ proto: 'wireguard', listen_port: '51820' },
	{ proto: 'wireguard', listen_port: '51820' },
	{ proto: 'wireguard', listen_port: '51821', disabled: '1' },
	{ proto: 'wireguard', listen_port: '65536' },
	{ proto: 'wireguard', listen_port: '0' },
	{ proto: 'wireguard', listen_port: '80 443' },
	{ proto: 'wireguard' },
	{ proto: 'other', listen_port: '555' }
];
const c = {
	get: (pkg, section, option) => state[option],
	set: (pkg, section, option, value) => { state[option] = value; return true; },
	delete: (pkg, section, option) => { delete state[option]; return true; },
	commit: (pkg) => { commits++; return true; },
	foreach: (pkg, type, fn) => { for (let s in interfaces) fn(s); }
};
function cursor() { return c; }

assert(!sync_wireguard(c));
assert(commits == 0);
state = { ban_allowflag: 'tcp udp 22 443 51820', managed_udp: '1', managed_ports: [ '51820' ] };
assert(sync_wireguard(c));
assert(state.ban_allowflag == 'tcp 22 443');
assert(state.managed_udp == null && state.managed_ports == null && state.ban_wgports == null);
assert(!sync_wireguard(c) && commits == 2);

state = { ban_allowflag: 'udp 51820', managed_udp: '1', managed_ports: '51820' };
assert(sync_wireguard(c));
assert(state.ban_allowflag == null);
state = { ban_allowflag: 'udp 53 51820', managed_udp: '0', managed_ports: '51820' };
assert(sync_wireguard(c));
assert(state.ban_allowflag == 'udp 53');
state = { ban_allowflag: 'tcp udp 22 51820', managed_udp: '1' };
assert(sync_wireguard(c));
assert(state.ban_allowflag == 'tcp 22 51820');
assert(!sync_wireguard(c));
state = { ban_allowflag: 'udp 53', managed_udp: '1', managed_ports: '51820' };
sync_wireguard(c);
assert(state.ban_allowflag == 'udp 53');

state = { ban_allowflag: 'tcp 22 51820', wg_through: '1' };
assert(sync_wireguard(c));
assert(state.ban_wgports == '51820');
assert(!sync_wireguard(c));
interfaces[2].disabled = '0';
assert(sync_wireguard(c));
assert(state.ban_wgports == '51820 51821');
state.country_mode = 'allow';
assert(sync_wireguard(c));
assert(state.ban_wgports == null);
state.country_mode = 'block';
assert(sync_wireguard(c));
assert(state.ban_wgports == '51820 51821');
state.ban_allowlistonly = '1';
assert(sync_wireguard(c));
assert(state.ban_wgports == null);
state.ban_allowlistonly = '0';
assert(sync_wireguard(c));
state.wg_through = '0';
assert(sync_wireguard(c));
assert(state.ban_wgports == null && state.ban_allowflag == 'tcp 22 51820');

state = { ban_allowflag: 'udp 51820', managed_udp: '1', managed_ports: '51820' };
c.commit = () => false;
assert(sync_wireguard(c) === null);
assert(state.managed_udp == '1' && state.managed_ports == '51820');
c.commit = () => true;
assert(sync_wireguard(c) === true);
assert(state.managed_udp == null && state.managed_ports == null);
assert(sync_wireguard(c) === false);
state = { wg_through: '1' };
push(interfaces, {proto: 'amneziawg', listen_port: '00009'});
assert(sync_wireguard(c) && state.ban_wgports == '51820 51821 9');
state = { wg_through: '1' };
c.set = () => false;
assert(sync_wireguard(c) === null);
UCODE
ucode "$tmp/test.uc"

# Load the setting via the packaged option filter. An unlisted setting
# otherwise looks correct in UCI while the rule generator sees no ports.
{
	sed -n '/^[[:space:]]*ban_options=" ban_/,/^[[:space:]]*list_cb() {/p' banip/files/banip-functions.sh | sed '$d'
	echo '}'
} > "$tmp/config.sh"
. "$tmp/config.sh"
config_cb
ban_wgports=''
option_cb ban_wgports '51820 51821'
[ "$ban_wgports" = '51820 51821' ]
sed -n '/^f_wg_input() {/,/^}/p' banip/files/banip-functions.sh > "$tmp/rules.sh"
. "$tmp/rules.sh"
ban_allowlistonly=0
nft_cnt=counter
ban_wgports="$ban_wgports 0 65536 00009"
[ "$(f_wg_input)" = 'add rule inet banIP wan-input udp dport 51820 counter accept
add rule inet banIP wan-input udp dport 51821 counter accept' ]
ban_wgports='51820; 443'
[ -z "$(f_wg_input)" ]
ban_wgports='51820'
ban_allowlistonly=1
[ -z "$(f_wg_input)" ]
echo "banIP WireGuard exceptions passed"

# Exercise the packaged transfer against a short write and a failed nft load.
{
	cat <<'EOF'
let written=3, status=0, failed=0, closed=0, text='abc';
function popen(cmd,mode) {
	assert(cmd=='nft -f -' && mode=='w');
	return { write: (v) => written, close: () => { closed++; return status; } };
}
function system(cmd) { failed++; }
function load() {
EOF
	sed -n "/const fd = popen('nft -f -'/,/^}/p" milkflint-ui/files/features/banip/bin/banip-sync
	cat <<'EOF'
load();
assert(closed==1 && failed==0);
written=2;
load();
assert(closed==2 && failed==1);
written=3;
status=1;
load();
assert(closed==3 && failed==2);
EOF
} | ucode -
