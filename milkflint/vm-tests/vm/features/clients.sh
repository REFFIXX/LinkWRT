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
last_seen() {
	local file=/tmp/milkflint/seen.json other=02:00:00:00:00:ff now then
	want "the router has been up for 100 seconds" '[ "$(cut -d. -f1 /proc/uptime)" -ge 100 ]' 110
	want "the client answers the router" 'ping -c 1 -W 2 "$HOME_IP"'
	/etc/init.d/milkflint-watch stop
	never "watch has stopped" 'pgrep -f "^/usr/bin/ucode /usr/libexec/milkflint/watch$"'
	now=$(cut -d. -f1 /proc/uptime)
	then=$((now - 100))
	echo "{\"at\":$now,\"devices\":{\"$other\":$then}}" >"$file"
	/etc/init.d/milkflint-watch start
	want "watch hears the client and remembers the other device" \
		"[ \"\$(jsonfilter -i $file -e '@.devices[\"$other\"]')\" = $then ] && [ \"\$(jsonfilter -i $file -e '@.devices[\"$HOME_MAC\"]')\" -ge $now ]"
}
check() {
	[ -x /usr/libexec/milkflint/seen.uc ] && last_seen
	# the cable to the home client is new after each start (network.sh)
	/etc/init.d/milkflint-device-limits restart
	is milkflint.limit_021122334450.down 8000
	is milkflint.icon_021122334450.icon tv
	want "the ports have the limit" 'tc filter show dev home0 egress | grep -q "rate 8Mbit" && tc filter show dev home0 ingress | grep -q "rate 8Mbit"' 10
	want "its downloads keep to 8 Mbit/s" 'n=$(down); echo "$n bytes/s"; [ "$n" -gt 600000 ] && [ "$n" -lt 1250000 ]'
	want "its uploads keep to 8 Mbit/s" 'n=$(up); echo "$n bytes/s"; [ "$n" -gt 600000 ] && [ "$n" -lt 1250000 ]'
	want "the router's own page is not limited" 'n=$(at_home curl -s -o /dev/null -w "%{speed_download}" http://192.168.1.1/vm-big | cut -d . -f 1); echo "$n bytes/s"; [ "$n" -gt 6000000 ]'
}
