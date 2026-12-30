#!/bin/sh
# Use a private bridge tree and log tc commands. Never touch live filters.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/device-limits"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/net/br-lan/brif/lan1"
echo '02:00:00:00:00:02' > "$tmp/net/br-lan/address"
sed -e "s|/sys/class/net|$tmp/net|g" -e "s|/var/run/milkflint-device-limits|$tmp/list|g" \
    -e "s|/var/lock/milkflint-device-limits|$tmp/lock|g" bin/device-limits > "$tmp/script"
if grep -qE '/sys/class/net|/var/(lock|run)/' "$tmp/script"; then exit 1; fi
flock() { test "$fail" != lock; }
ip() { echo '3: br-lan inet 192.168.1.1/24'; }
logger() { :; }
tc() {
	echo "$*" >>"$tmp/calls"
	[ "$fail:$1:$2" != 'tc:filter:add' ]
}
uci() {
	case "$2:$3" in
		show:milkflint)
			[ "$fail" != read ] || return 1
			printf 'milkflint.limit_020000000001=device_limit\nmilkflint.limit_020000000001.down=5000\n'
			;;
		get:*.mac) echo "$mac" ;;
		get:*.down) [ "$fail" != rate ] || return 1; echo "$speed" ;;
		get:firewall.*) [ "$fail" = offload ] && echo 1 || echo 0 ;;
		*) return 1 ;;
	esac
}
run() (set +e; set -- "$1"; . "$tmp/script")
fail= speed=5000 mac=02:00:00:00:00:01
run save
test "$(wc -l < "$tmp/list")" = 3
cp "$tmp/list" "$tmp/before"
: >"$tmp/calls"
for fail in lock read rate; do
	if run save; then exit 1; fi
done
fail=
for speed in abc 10000001 00042 999999999999999999999; do
	if run save; then exit 1; fi
done
speed=5000 mac=02:00:00:00:00:04
if run save; then exit 1; fi
mac=02:00:00:00:00:01
cmp "$tmp/before" "$tmp/list"
[ ! -s "$tmp/calls" ]
run stop
while read -r dev way pref proto handle; do
	grep -Fxq "filter del dev $dev $way pref $pref protocol $proto handle $handle flower" "$tmp/calls"
done <"$tmp/before"
test "$(wc -l < "$tmp/calls")" = 3
for fail in tc offload; do
	if run save; then exit 1; fi
done
fail=
rmdir "$tmp/net/br-lan/brif/lan1"
if run save; then exit 1; fi
echo 'Device limits passed'
