#!/bin/sh
# Exercise the packaged lifecycle with no access to the host's init or UCI.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/mesh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sed -e 's|^service=/etc/init.d/mesh11sd$|service=mock_service|; /\[ -x "\$service" \]/d' \
	-e "s|/usr/share/milkflint/addon|$tmp/addon|g" \
	-e 's|\[ -x /etc/init.d/odhcpd \]|[ -n "$v6" ]|g;s|/etc/init.d/odhcpd|v6_service|g' bin/mesh-sync > "$tmp/sync"
v6= ra=disabled
v6_service() {
	echo "v6:$1" >> "$tmp/actions"
	case "$1" in
		enabled|running) [ "$v6" = active ] ;;
		start) [ "$v6" != fail ] ;;
		*) return 0 ;;
	esac
}
grep -q '^service=mock_service$' "$tmp/sync"
mock_service() {
	echo "$1" >> "$tmp/actions"
	case "$1" in
		enabled) [ "$boot" = 1 ] ;;
		running) [ "$running" = 1 ] ;;
		disable) [ "$fail" = 0 ] ;;
	esac
}
uci() {
	case "$*" in
		'-q get mesh11sd.setup.enabled') echo "$enabled" ;;
		'-q get mesh11sd.setup.auto_config') echo "$auto" ;;
		'-q show wireless') echo "wireless.backhaul.mode='$mode'" ;;
		'set mesh11sd.setup.enabled=0'|'commit mesh11sd') echo "$*" >> "$tmp/actions" ;;
		'-q get dhcp.lan.ra') echo "$ra" ;;
		'-q get dhcp.lan.dhcpv6') echo disabled ;;
		*) exit 2 ;;
	esac
}
ubus() {
	if [ "$running" = 1 ]; then echo '{"mesh11sd":{"instances":{"instance1":{}}}}'; else echo '{"mesh11sd":{"instances":{}}}'; fi
}
check() {
	: > "$tmp/actions"
	(. "$tmp/sync") || exit 1
	actual=$(paste -sd, "$tmp/actions")
	[ "$actual" = "$expected" ] || { echo "expected $expected, got $actual"; exit 1; }
}
fail=0 enabled=0 auto=0 mode=ap running=0 boot=1
expected=disable
check boot
running=1
expected=disable,stop
check save
enabled=1 auto=1 boot=0 running=0
expected=enabled,enable
check boot
expected=enabled,enable,running,start
check save
auto=2
check save
mode=mesh auto=0 running=1 boot=1
expected=enabled,running,restart
check save
mode=ap
expected='set mesh11sd.setup.enabled=0,commit mesh11sd,disable,stop'
check boot
fail=1 enabled=0
if (. "$tmp/sync"); then echo 'disable failure was ignored'; exit 1; fi
echo 'mesh11sd lifecycle passed'

fail=0 enabled=1 mode=mesh auto=0 boot=1 running=1
expected=enabled,running
check ensure
v6=active ra=server
expected=enabled,running,restart,v6:enabled,v6:running
check save
v6=inactive
expected=enabled,running,restart,v6:enabled,v6:enable,v6:running,v6:start
check save
v6=fail
if (set -- save; . "$tmp/sync"); then echo 'IPv6 failure was ignored'; exit 1; fi
touch "$tmp/addon"
expected=
check ensure
enabled=0 running=0
expected=disable,v6:enabled
check ensure
