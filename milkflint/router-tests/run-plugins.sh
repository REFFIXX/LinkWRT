#!/bin/sh
# Loads every LinkWRT plugin in OpenWrt in Docker, and calls every method the
# pages read. Then it tests a pause that is set while the service writes, the history of changes, the shells of the Terminal, the Cloudflare Tunnel plugin, the sign-in with Cloudflare Access, the packages that come back after an upgrade, the newest firmware, the port of Smart Queue, IPv6 with Multi-WAN, the login at MaxMind, the fan, the switch on the side, the reading of the mesh, and the weeks of the Weekly Report. On Linux or a Mac:
#   milkflint/router-tests/run-plugins.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
files=$here/../../package/milkflint/milkflint-ui/files
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT

# The same places as in package/milkflint/milkflint-ui/Makefile
mkdir -p "$root/plugins" "$root/acl" "$root/libexec" "$root/button" "$root/cgi"
cp "$files/rpcd.uc" "$root/plugins/milkflint"
cp "$files/acl.json" "$root/acl/milkflint-ui.json"
for feature in "$files"/features/*/; do
	id=$(basename "$feature")
	[ ! -f "$feature/rpcd.uc" ] || cp "$feature/rpcd.uc" "$root/plugins/milkflint-$id"
	[ ! -f "$feature/acl.json" ] || cp "$feature/acl.json" "$root/acl/milkflint-$id.json"
	[ ! -f "$feature/cgi" ] || cp "$feature/cgi" "$root/cgi/milkflint-$id"
	[ ! -d "$feature/bin" ] || cp "$feature"/bin/* "$root/libexec/"
	[ ! -d "$feature/rc.button" ] || cp "$feature"/rc.button/* "$root/button/"
done
cp "$files/features/sqm/uci-defaults" "$root/libexec/sqm-uci-defaults"
cp "$files/features/mwan3/uci-defaults" "$root/libexec/mwan3-uci-defaults"
cp "$files/features/dynamic-dns/uci-defaults" "$root/libexec/ddns-uci-defaults"
cp "$files/features/controls/init" "$root/libexec/controls-init"
mkdir "$root/libexec/lights"
cp "$here"/../../package/base-files/files/etc/diag.sh "$here"/../../package/base-files/files/etc/init.d/led "$here"/../../package/base-files/files/lib/functions/leds.sh "$root/libexec/lights/"
cp "$files/features/packages/apk-hook" "$root/libexec/packages-apk-hook"
# On an older OpenWrt they are LinkUI, whose build does this too.
if [ -n "${OPENWRT:-}" ]; then
	cp "$here/../milkui/files/older-ucode.uc" "$root/libexec/"
	python3 "$here/../milkui/build.py" --older-ucode "$root/plugins" "$root/libexec" "$root/cgi"
fi
chmod -R a+rX "$root"
chmod a+x "$root"/libexec/* "$root"/cgi/*

# OPENWRT=25.12.0 for another version of OpenWrt: LinkUI also runs on the older ones
image=milkflint-router-tests-plugins${OPENWRT:+-$OPENWRT}
"$here/image.sh" plugins "$image"
# in_openwrt COMMAND: in an OpenWrt of its own, so that two of them can run at the same time
in_openwrt() {
	docker run --rm --network none \
		-v "$root/plugins:/usr/share/rpcd/ucode:ro" \
		-v "$root/acl:/usr/share/rpcd/acl.d:ro" \
		-v "$root/libexec:/usr/libexec/milkflint:ro" \
		-v "$root/cgi:/tmp/www/cgi-bin:ro" \
		-v "$root/button/BTN_0:/etc/rc.button/BTN_0:ro" \
		-v "$here:/tests:ro" \
		"$image" ash -c "$1"
}
# it runs with an internet that lies, so not next to the others in one OpenWrt
in_openwrt 'ash /tests/upgrade-newest.sh' >"$root/newest" 2>&1 &
newest=$!
# it writes the router's network and sqm, so it has an OpenWrt of its own too
in_openwrt 'ash /tests/sqm-port.sh /usr/libexec/milkflint/sqm-uci-defaults' >"$root/sqm" 2>&1 &
sqm=$!
in_openwrt 'ash /tests/mwan3-ipv6.sh /usr/libexec/milkflint/mwan3-uci-defaults' >"$root/mwan3" 2>&1 &
mwan3=$!
in_openwrt 'ash /tests/plugins.sh && ash /tests/steering.sh && ucode /tests/bad-input.uc && ucode /tests/pause-race.uc && ucode /tests/history.uc && ucode /tests/tailscale-reach.uc && ucode /tests/old-names.uc && ucode /tests/terminal.uc && ash /tests/cloudflared.sh && ash /tests/cloudflare-access.sh && ash /tests/firewall-log.sh && ash /tests/maxmind.sh && ash /tests/ddns-log.sh && ash /tests/ddns-provider.sh /usr/libexec/milkflint/ddns-uci-defaults && ash /tests/packages.sh && ash /tests/adguardhome.sh && ucode /tests/adguard-lookups.uc && ucode /tests/address.uc && ucode /tests/diagnostics-line.uc && ucode /tests/weeks.uc && ucode /tests/own-files.uc && ucode /tests/dns-allowed.uc && ucode /tests/lan-names.uc && ash /tests/dns-time.sh && ucode /tests/ap-devices.uc && ucode /tests/geo.uc && ucode /tests/banip-lists.uc && ucode /tests/banip-live.uc && ucode /tests/local-dns.uc && ucode /tests/fan.uc /tmp/fan && ash /tests/limit.sh && ucode /tests/wifi-login.uc && ucode /tests/controls.uc /tmp/controls && ash /tests/controls-start.sh /usr/libexec/milkflint/controls-init && ash /tests/case-lights.sh /usr/libexec/milkflint/lights && PATH=/tmp/mesh-bin:$PATH ucode /tests/mesh-status.uc /tmp/mesh-bin'
code=0
wait "$newest" || code=$?
wait "$sqm" || code=$?
wait "$mwan3" || code=$?
cat "$root/newest" "$root/sqm" "$root/mwan3"
exit "$code"
