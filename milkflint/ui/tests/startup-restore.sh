#!/bin/sh
# Exercise the first boot after sysupgrade without touching real services.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export tmp
mkdir "$tmp/init" "$tmp/bin"
export PATH="$tmp/bin:$PATH"

cat > "$tmp/bin/uci" <<'EOF'
#!/bin/sh
[ "$1 $2" = '-q get' ] || exit 1
awk -v key="$3" '$1 == key { print $2; found = 1 } END { exit !found }' "$tmp/settings"
EOF
cat > "$tmp/bin/service" <<'EOF'
#!/bin/sh
name=$(basename "$0")
case "$1" in
	enable) [ ! -f "$tmp/$name.fail" ] || exit 1; touch "$tmp/$name.on" ;;
	enabled) [ -e "$tmp/$name.on" ] ;;
	start) echo "$name" >> "$tmp/started" ;;
	*) exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/uci" "$tmp/bin/service"
for name in mwan3 samba4 rpcbind nfsd wsdd2 tailscale minidlna adguardhome sqm unrelated; do
	ln -s "$tmp/bin/service" "$tmp/init/$name"
done

# Redirect the init commands but keep the path names in the backup intact.
sed -e 's|"/etc/init.d/|"$tmp/init/|g' \
    -e 's|grep -Fqx "$tmp/init/|grep -Fqx "/etc/init.d/|' \
    -e 's|/etc/exports|$tmp/exports|g' \
    -e 's|/etc/milkflint/mwan3.initialized|$tmp/old-marker|' \
    startup/uci-defaults-upgrade > "$tmp/restore"
sed -e 's|/etc/init.d/|$tmp/init/|g' \
    -e 's|/tmp/milkflint-start-services|$tmp/list|' \
    startup/init > "$tmp/start"

restore() { sh "$tmp/restore" "$tmp/disabled" "$tmp/list"; }
: > "$tmp/settings"
restore
[ ! -e "$tmp/list" ]
cat > "$tmp/disabled" <<'EOF'
/etc/init.d/boot disable
/etc/init.d/done disable
/etc/init.d/rpcd disable
/etc/init.d/network disable
/etc/init.d/nfsd disable
/etc/init.d/rpcbind disable
/etc/init.d/tailscale disable
/etc/init.d/network-extra disable
exit 0
EOF
restore
[ ! -e "$tmp/list" ]
[ "$(wc -l < "$tmp/disabled")" -eq 5 ]
grep -qx '/etc/init.d/network-extra disable' "$tmp/disabled"

cat > "$tmp/settings" <<'EOF'
milkflint.defaults.mwan3 1
milkflint.defaults.usb_share_off 1
milkflint.defaults.tailscale_off 1
milkflint.usb.sharing 1
minidlna.config.enabled 1
adguardhome.config.enabled 0
EOF
restore
[ ! -e "$tmp/rpcbind.on" ] && [ ! -e "$tmp/nfsd.on" ] && [ ! -e "$tmp/tailscale.on" ] || exit 1
touch "$tmp/sqm.on"
echo sqm >> "$tmp/list"
# An entry disabled by a later script must stay off.
rm "$tmp/minidlna.on"
echo unrelated >> "$tmp/list"
touch "$tmp/unrelated.on"
(. "$tmp/start"; boot; boot)
[ "$(paste -sd, "$tmp/started")" = mwan3,samba4,wsdd2,sqm ]
[ ! -e "$tmp/list" ]
echo 'milkflint.defaults.mwan3_off 1' > "$tmp/settings"
restore
[ "$(cat "$tmp/list")" = mwan3 ]
# Only restore manually configured NFS. Its helper must start first.
: > "$tmp/disabled"
echo 'milkflint.defaults.usb_share_off 1' > "$tmp/settings"
echo '# MilkFlint USB shares. Rewritten when sharing is saved.' > "$tmp/exports"
: > "$tmp/list"
restore
[ "$(cat "$tmp/list")" = samba4 ]
echo '/mnt/nas 192.168.1.5(ro)' > "$tmp/exports"
: > "$tmp/list"
: > "$tmp/started"
restore
(. "$tmp/start"; boot)
[ "$(paste -sd, "$tmp/started")" = samba4,rpcbind,nfsd ]
# A failed enable must not schedule a start.
: > "$tmp/list"
touch "$tmp/samba4.fail"
if restore; then exit 1; fi
! grep -qx samba4 "$tmp/list" || exit 1
echo 'Service restore passed'
