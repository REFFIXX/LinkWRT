#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sed -n '/^if .*get milkflint.defaults.ipv6_ra_default/,/^fi$/p' uci-defaults.sh > "$tmp/migrate"
test -s "$tmp/migrate"
uci() {
	[ "$1" != -q ] || shift
	case "$1" in
		get)
			case "$2" in
				milkflint.mode.mode) echo "$mode" ;;
				dhcp.lan) echo dhcp ;;
				dhcp.lan.ra) echo "$ra" ;;
				"$custom") echo 120 ;;
				*) return 1 ;;
			esac ;;
		set) echo "$2" >> "$tmp/changes" ;;
		commit) test "$fail" = 0 ;;
		batch) cat > "$tmp/marker" ;;
		*) exit 1 ;;
	esac
}
check() {
	mode=$1 ra=$2 custom=$3 fail=0
	: > "$tmp/changes"
	(. "$tmp/migrate")
	test "$(grep -c interval "$tmp/changes" || :)" = "$4"
}
check ap server none 0
check router relay none 0
check router server dhcp.lan.ra_lifetime 0
check router server dhcp.lan.ra_mininterval 0
check router server dhcp.lan.ra_maxinterval 0
check router server none 2
grep -q ipv6_ra_default "$tmp/marker"
: >"$tmp/marker"
fail=1
if (. "$tmp/migrate"); then exit 1; fi
test ! -s "$tmp/marker"
