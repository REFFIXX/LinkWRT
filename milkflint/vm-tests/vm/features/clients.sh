# A speed limit and an icon for one device, as its page saves them.
on() {
	uci -q batch <<-X
		set milkflint.limit_021122334450=device_limit
		set milkflint.limit_021122334450.mac='$HOME_MAC'
		set milkflint.limit_021122334450.down='8000'
		set milkflint.limit_021122334450.up='8000'
		set milkflint.icon_021122334450=device_icon
		set milkflint.icon_021122334450.mac='$HOME_MAC'
		set milkflint.icon_021122334450.icon='tv'
		commit milkflint
	X
	[ -x /etc/init.d/milkflint-device-limits ] && /etc/init.d/milkflint-device-limits restart
	rpc milkflint.sqm sync @.enabled
}
# bytes a second, and 0 if it failed
down() { at_home curl -s -m 20 -o /dev/null -w '%{speed_download}' "http://$WEB/big" | cut -d . -f 1; }
up() { at_home curl -s -m 20 -o /dev/null -w '%{speed_upload}' --data-binary @/tmp/isp/big "http://$WEB/cgi-bin/__up" | cut -d . -f 1; }

# The methods of All devices, as installed on this router.
grant() {
	local method
	for method in $(jsonfilter -i /usr/share/rpcd/acl.d/milkflint-clients.json -e "@[\"milkflint-clients\"].$1.ubus[\"milkflint.devices\"][*]"); do
		ubus call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"ubus\",\"objects\":[[\"milkflint.devices\",\"$method\"]]}"
	done
}
wake() {
	curl -s -m 10 http://127.0.0.1/ubus -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"call\",\"params\":[\"$sid\",\"milkflint.devices\",\"wake\",{\"mac\":\"$HOME_MAC\"}]}"
}
listen() {
	ip netns exec "$1" ucode -e '
		import * as socket from "socket";
		const s = socket.create(socket.AF_INET, socket.SOCK_DGRAM);
		assert(s.bind({ address: "0.0.0.0", port: 9 }));
		sleep(3000);
		const got = s.recv(1024, socket.MSG_DONTWAIT);
		if (ARGV[0] == "isp")
			assert(got == null);
		else {
			const mac = hexdec(replace(ARGV[1], /:/g, ""));
			assert(length(got) == 102 && substr(got, 0, 6) == hexdec("ffffffffffff"));
			for (let i = 6; i < 102; i += 6)
				assert(substr(got, i, 6) == mac);
			assert(s.recv(1024, socket.MSG_DONTWAIT) == null);
		}
		s.close();
	' "$1" "$HOME_MAC"
}
check_wake() {
	local sid home isp
	sid=$(ubus call session create '{"timeout":60}' | jsonfilter -e '@.ubus_rpc_session')
	grant read
	if wake | grep -q "Access denied"; then ok "read alone cannot wake a device"; else not_ok "read alone cannot wake a device"; fi
	grant write
	listen home & home=$!
	listen isp & isp=$!
	sleep 1
	# and on the guest network of wifi-guest.sh
	if wake | jsonfilter -e '@.result[1].networks[*]' | grep -qx lan; then ok "wake on LAN"; else not_ok "wake on LAN"; fi
	if wait "$home"; then ok "one packet at home"; else not_ok "one packet at home"; fi
	if wait "$isp"; then ok "none on the internet line"; else not_ok "none on the internet line"; fi
	ubus call session destroy "{\"ubus_rpc_session\":\"$sid\"}"
}
check() {
	check_wake
	# the cable to the home client is new after each start (network.sh)
	/etc/init.d/milkflint-device-limits restart
	is milkflint.limit_021122334450.down 8000
	is milkflint.icon_021122334450.icon tv
	want "the ports have the limit" 'tc filter show dev home0 egress | grep -q "rate 8Mbit" && tc filter show dev home0 ingress | grep -q "rate 8Mbit"' 10
	want "its downloads keep to 8 Mbit/s" 'n=$(down); echo "$n bytes/s"; [ "$n" -gt 600000 ] && [ "$n" -lt 1250000 ]'
	want "its uploads keep to 8 Mbit/s" 'n=$(up); echo "$n bytes/s"; [ "$n" -gt 600000 ] && [ "$n" -lt 1250000 ]'
	want "the router's own page is not limited" 'n=$(at_home curl -s -o /dev/null -w "%{speed_download}" http://192.168.1.1/vm-big | cut -d . -f 1); echo "$n bytes/s"; [ "$n" -gt 6000000 ]'
}
