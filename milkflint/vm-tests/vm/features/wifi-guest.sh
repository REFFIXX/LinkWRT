# A guest network, as the page saves it (wifi-guest/model.ts, toChanges).
on() {
	radio=$(uci show wireless | sed -n 's/^wireless\.\([^.=]*\)=wifi-device$/\1/p' | head -n 1)
	uci -q batch <<-X
		set network.guest_dev=device
		set network.guest_dev.name='br-guest'
		set network.guest_dev.type='bridge'
		set network.guest_dev.bridge_empty='1'
		set network.guest=interface
		set network.guest.proto='static'
		set network.guest.device='br-guest'
		add_list network.guest.ipaddr='192.168.9.1/24'
		commit network
		set dhcp.guest=dhcp
		set dhcp.guest.interface='guest'
		set dhcp.guest.start='100'
		set dhcp.guest.limit='150'
		set dhcp.guest.leasetime='2h'
		set dhcp.guest.ignore='0'
		set dhcp.guest.dhcpv4='server'
		commit dhcp
		set firewall.guest=zone
		set firewall.guest.name='guest'
		add_list firewall.guest.network='guest'
		set firewall.guest.input='REJECT'
		set firewall.guest.output='ACCEPT'
		set firewall.guest.forward='REJECT'
		set firewall.guest_wan=forwarding
		set firewall.guest_wan.src='guest'
		set firewall.guest_wan.dest='wan'
		set firewall.guest_dns=rule
		set firewall.guest_dns.name='Allow-DNS-Guest'
		set firewall.guest_dns.src='guest'
		set firewall.guest_dns.dest_port='53'
		add_list firewall.guest_dns.proto='tcp'
		add_list firewall.guest_dns.proto='udp'
		set firewall.guest_dns.target='ACCEPT'
		set firewall.guest_dhcp=rule
		set firewall.guest_dhcp.name='Allow-DHCP-Guest'
		set firewall.guest_dhcp.src='guest'
		set firewall.guest_dhcp.dest_port='67'
		add_list firewall.guest_dhcp.proto='udp'
		set firewall.guest_dhcp.family='ipv4'
		set firewall.guest_dhcp.target='ACCEPT'
		commit firewall
		set wireless.guest_$radio=wifi-iface
		set wireless.guest_$radio.device='$radio'
		set wireless.guest_$radio.mode='ap'
		set wireless.guest_$radio.network='guest'
		set wireless.guest_$radio.ssid='VM Guest'
		set wireless.guest_$radio.encryption='psk2'
		set wireless.guest_$radio.key='vm-test-1234'
		set wireless.guest_$radio.isolate='1'
		set wireless.guest_$radio.bridge_isolate='1'
		set wireless.guest_$radio.disabled='0'
		commit wireless
		set sqm.guest=queue
		set sqm.guest.enabled='1'
		set sqm.guest.interface='br-guest'
		set sqm.guest.upload='20000'
		set sqm.guest.download='10000'
		set sqm.guest.qdisc='cake'
		set sqm.guest.script='piece_of_cake.qos'
		set sqm.guest.linklayer='none'
		set sqm.guest.qdisc_advanced='1'
		set sqm.guest.qdisc_really_really_advanced='1'
		set sqm.guest.iqdisc_opts='nonat dual-srchost'
		set sqm.guest.eqdisc_opts='nonat dual-dsthost'
		commit sqm
	X
	/etc/init.d/network reload
	/etc/init.d/firewall reload
	/etc/init.d/dnsmasq restart
	rpc milkflint.sqm sync @.enabled
}
# a guest's phone, on the bridge of the guests
guest() { ip netns exec guest "$@"; }
check() {
	want "it is on the air" "iw dev | grep -q 'ssid VM Guest'" 90
	want "its network is up" 'ip -4 addr show br-guest | grep -q 192.168.9.1'
	ip netns add guest 2>/dev/null
	ip link add guest0 type veth peer name eth0 netns guest 2>/dev/null
	ip link set guest0 up master br-guest
	ip -n guest link set eth0 up
	ip -n guest addr add 192.168.9.77/24 dev eth0 2>/dev/null
	ip -n guest route add default via 192.168.9.1 2>/dev/null
	want "a guest finds a name" "guest nslookup vm-test.example 192.168.9.1 | grep -q $WEB"
	want "a guest gets an address" 'guest udhcpc -i eth0 -n -q -t 3 -s /bin/true'
	want "what guests download has a limit" 'tc qdisc show dev br-guest root | grep -q "cake.*bandwidth 20Mbit"' 20
	want "what guests upload has a limit" 'tc qdisc show dev ifb4br-guest root | grep -q "cake.*bandwidth 10Mbit" && tc filter show dev br-guest ingress | grep -q ifb4br-guest' 20
	# on the router it has the ingress hook of every bridge, and Smart Queue goes in there too
	[ ! -x /usr/sbin/bridger ] || want "bridger is on their bridge too" 'tc qdisc show dev br-guest | grep -q clsact' 20
	never "a guest cannot open the router's page" 'guest curl -s -m 4 http://192.168.9.1/'
	never "a guest cannot reach a device at home" "guest ping -c 1 -W 2 $HOME_IP"
}
