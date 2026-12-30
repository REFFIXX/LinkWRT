#!/bin/sh
# Host test with the base translation installed and one missing app translation.
set -eu
top=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cd "$d"
sed -e 's@^PID=.*@PID=./worker.pid@' -e 's@^OUT=.*@OUT=./worker.log@' \
    -e 's@^rm -rf /tmp/luci-.*@:@' \
    "$top/package/milkflint/milkflint-ui/files/features/luci-access/bin/luci-language" >worker
if grep -Eq '/(tmp|var/run)/' worker; then exit 1; fi
cat >apk <<'EOF'
#!/bin/sh
echo "$*" >>calls
case "$*" in
    'info -e luci-i18n-base-de'|'info -e luci-i18n-network-de') exit 0 ;;
    'info -e '*) exit 1 ;;
    info) printf 'luci-app-network\nluci-app-firewall\n' ;;
esac
EOF
cat >uci <<'EOF'
#!/bin/sh
[ "$1" != "$fail_step" ]
EOF
chmod +x apk uci
export PATH="$PWD:$PATH"
fail_step=none sh worker de
[ ! -f worker.log ]
[ "$(grep -c ' add ' calls)" = 1 ]
grep -q ' add .*luci-i18n-firewall-de$' calls
for fail_step in set commit; do
    if fail_step="$fail_step" sh worker de; then exit 1; fi
    grep -q 'Could not save' worker.log
done
echo 'LuCI language checks passed'
