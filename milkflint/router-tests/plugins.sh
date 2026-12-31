# Runs in OpenWrt, from run-plugins.sh. Every LinkWRT plugin has to load, and
# every method the pages may read has to answer without throwing. A ucode mistake
# such as a function that is not exported compiles, and shows only here.
# The container has no radios, no internet, and few packages, so what the methods
# answer is not checked. rpcd reports a script that threw as "Unknown error".

log=/tmp/rpcd.log
if ! ubus list >/dev/null 2>&1; then
	mkdir -p /var/run/ubus /var/lock /tmp/run
	ubusd &
	sleep 1
	rpcd >"$log" 2>&1 &
	sleep 4
fi

failed=0
tried=0
missing=
for acl in /usr/share/rpcd/acl.d/milkflint*.json; do
	# "object method" for each method in the read part of the access list
	ucode -e '
		import { readfile } from "fs";
		for (let role, acl in json(readfile(ARGV[0])))
			for (let object, methods in acl.read?.ubus ?? {})
				if (index(object, "milkflint") == 0)
					for (let method in methods) print(object, " ", method, "\n");
	' "$acl"
done | sort -u >/tmp/reads

while read -r object method; do
	if ! ubus list "$object" >/dev/null 2>&1; then
		case " $missing " in *" $object "*) ;; *) missing="$missing $object"; echo "not ok - $object did not load" ;; esac
		failed=1
		continue
	fi
	tried=$((tried + 1))
	error=$(ubus -t 25 call "$object" "$method" '{}' 2>&1 >/dev/null </dev/null)
	case "$error" in
	*"Unknown error"*)
		echo "not ok - $object $method threw"
		failed=1
		;;
	esac
done </tmp/reads

# a backup that was cut off, or is no backup, is refused before a setting changes
backup=/tmp/milkflint-restore.tar.gz
for bad in cut other; do
	if [ "$bad" = cut ]; then
		tar -czf /tmp/whole.tar.gz -C / etc/config 2>/dev/null
		head -c $(($(wc -c </tmp/whole.tar.gz) / 2)) /tmp/whole.tar.gz >$backup
	else
		tar -czf $backup -C / etc/passwd 2>/dev/null
	fi
	case "$(ubus call milkflint.maintenance restore '{}' 2>&1)" in
	*"Nothing was changed"*) ;;
	*) echo "not ok - a bad backup ($bad) was not refused"; failed=1 ;;
	esac
done
rm -f $backup /tmp/whole.tar.gz

# the saved token of Notifications never goes to another server
alerts=/etc/milkflint/notifications.json
[ ! -f $alerts ] || mv $alerts /tmp/alerts.kept
# alerts SERVER TOKEN TOKEN_SET
alerts() {
	ubus call milkflint.notifications set '{"enabled":false,"server":"'"$1"'","topic":"home","token":"'"$2"'","token_set":'"$3"',"new_device":true,"interface_down":false,"internet_down":true,"firmware":true,"attack":true,"weekly":true,"public_address":false}' 2>&1
}
alerts https://ntfy.example.com tk_secret true >/dev/null
for server in https://other.example.com http://ntfy.example.com https://ntfy.example.com:8443; do
	case "$(alerts $server '' false)" in
	*'"error"'*) ;;
	*) echo "not ok - the token went along to $server"; failed=1 ;;
	esac
	case "$(ubus call milkflint.notifications test '{"server":"'$server'","topic":"home","token":"","token_set":false}' 2>&1)" in
	*'another server'*) ;;
	*) echo "not ok - a test would send the token to $server"; failed=1 ;;
	esac
done
grep -q '"server": *"https://ntfy.example.com"' $alerts || { echo "not ok - a refused save changed the server"; failed=1; }
case "$(alerts https://ntfy.example.com/ '' false)" in
*'"token_set": true'*) ;;
*) echo "not ok - the same server lost its token"; failed=1 ;;
esac
case "$(alerts https://other.example.com '' true)" in
*'"token_set": false'*) ;;
*) echo "not ok - another server without a token could not be saved"; failed=1 ;;
esac
rm -f $alerts
[ ! -f /tmp/alerts.kept ] || mv /tmp/alerts.kept $alerts

# a VPN profile keeps AmneziaWG's fields, and refuses what could be a command
profiles=/etc/milkflint/vpn-profiles.json
[ ! -f $profiles ] || mv $profiles /tmp/profiles.kept
case "$(ubus call milkflint.vpn profiles)" in
*'"profiles": ['*']'*) ;;
*) echo "not ok - no VPN file should give an empty list"; failed=1 ;;
esac
profile() {
	ubus call milkflint.vpn set_profiles '{"active":"a","profiles":[{"id":"a","name":"A","private_key":"","addresses":[],"mtu":"","public_key":"","preshared_key":"","endpoint_host":"nl.example.com","endpoint_port":"51820","keepalive":"25","dns":[],"disguise":{"awg_i1":"'"$1"'"}}]}' 2>&1
}
case "$(profile '<b 0xc0ff><r 16>')" in
*'"awg_i1": "<b 0xc0ff><r 16>"'*) ;;
*) echo "not ok - a VPN profile lost its AmneziaWG fields"; failed=1 ;;
esac
case "$(profile '$(reboot)')" in
*'"error"'*) ;;
*) echo "not ok - a VPN profile took a bad AmneziaWG field"; failed=1 ;;
esac
printf '%s' '{"profiles":[{"id":"a","name":"A"},{},{"id":"a","name":"Duplicate"},{"id":"b","name":"B"}]}' > "$profiles"
case "$(ubus call milkflint.vpn profiles)" in
*Duplicate*) echo "not ok - a duplicate VPN profile was kept"; failed=1 ;;
*'"name": "A"'*'"name": "B"'*) ;;
*) echo "not ok - a bad VPN profile hid the good ones"; failed=1 ;;
esac
for damaged in '{' '{}'; do
	printf '%s\n' "$damaged" > "$profiles"
	cp "$profiles" /tmp/profiles.expected
	case "$(ubus call milkflint.vpn profiles)" in
	*'"profiles": ['*']'*) ;;
	*) echo "not ok - a damaged VPN file stopped recovery"; failed=1 ;;
	esac
	case "$(profile '<b 0xc0ff><r 16>')" in
	*'"name": "A"'*) ;;
	*) echo "not ok - a VPN profile could not be saved after recovery"; failed=1 ;;
	esac
	cmp -s /tmp/profiles.expected "$profiles.damaged" && [ "$(ls -l "$profiles.damaged" | cut -c1-10)" = -rw------- ] ||
		{ echo "not ok - the damaged VPN file was not kept as it was"; failed=1; }
	rm -f "$profiles.damaged" /tmp/profiles.expected
done
rm -f $profiles
[ ! -f /tmp/profiles.kept ] || mv /tmp/profiles.kept $profiles

# a search for networks also takes a radio by its name in the settings; there is none here to hear anything
[ ! -f /etc/config/wireless ] || mv /etc/config/wireless /tmp/wireless.kept
printf "config wifi-device 'radio0'\n\toption band '2g'\n" >/etc/config/wireless
search() { ubus call milkflint.wifiscan start '{"ifaces":["'"$1"'"]}' 2>&1; }
case "$(search nope)" in
*'"invalid iface"'*) ;;
*) echo "not ok - a search took a name that is no radio"; failed=1 ;;
esac
started=$(search radio0)
for i in 1 2 3 4 5; do
	results=$(ubus call milkflint.wifiscan results)
	case "$results" in *'"running"'*) sleep 1 ;; *) break ;; esac
done
case "$started" in
*'"started": true'*) ;;
*) echo "not ok - a search did not take a radio: $started"; failed=1 ;;
esac
[ "$(echo "$results" | jsonfilter -e '@.state' -e '@.radios[0].band' -e '@.radios[0].error' | tr '\n' ' ')" = 'done 2g no such radio ' ] ||
	{ echo "not ok - a radio that is not there: $results"; failed=1; }
rm -f /etc/config/wireless
[ ! -f /tmp/wireless.kept ] || mv /tmp/wireless.kept /etc/config/wireless

[ "$tried" -ge 60 ] || { echo "not ok - only $tried methods were called"; failed=1; }
if [ "$failed" = 0 ]; then
	echo "ok - $tried methods answered"
elif [ -f "$log" ]; then
	echo "--- rpcd"
	tail -n 60 "$log"
fi
exit "$failed"
