# To access point mode and back, with every feature on. The LAN keeps its
# address, so that ../run.py still reaches the router.
feature=mode
switched() { [ "$(rpc milkflint.mode status @.switching)" = false ] && [ "$(rpc milkflint.mode status @.mode)" = "$1" ]; }
rpc milkflint.mode switch '{"mode":"ap","proto":"static","ipaddr":"192.168.1.1","netmask":"255.255.255.0","gateway":"192.168.1.2","dns":["192.168.1.2"],"bridge_offload":false}' @
want "it is an access point" 'switched ap' 180
want "that gives no addresses" '[ "$(uci -q get dhcp.lan.ignore)" = 1 ]' 10
want "that looks for the devices of the main router" '[ "$(rpc milkflint.devices names @.ap)" = true ] && [ -s /tmp/milkflint/lan-names.json ]' 60
never "without Smart Queue" 'tc qdisc show | grep -q "^qdisc cake"'
want "without banIP" '! enabled banip && ! nft list table inet banIP' 60
(
	feature=wifi-guest
	. ./features/wifi-guest.sh
	on_ap
	check_ap
	exit "$failed"
) || failed=1
rpc milkflint.mode switch '{"mode":"router"}' @
want "it is a router again" 'switched router' 120
want "banIP is on again" 'enabled banip && nft list table inet banIP' 120
want "the guest network has its address again" 'ip -4 addr show br-guest | grep -q 192.168.9.1' 60
want "without the access point's tag" '! ip link show master br-guest | grep -q "[.]30@"' 30
want "with IPv6 on its bridge again" '[ "$(cat /proc/sys/net/ipv6/conf/br-guest/disable_ipv6)" = 0 ]' 30
want "device control runs again" 'pgrep -f /usr/libexec/milkflint/device-control' 30
# the switch made the LAN bridge new, without the cables of the test
sh ./network.sh again
