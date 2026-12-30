#!/bin/sh
# Host test. All panel and bus calls go to local recorders.
set -eu
top=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cd "$d"
sed 's|^INIT=.*|INIT=./panel|' "$top/package/milkflint/milkflint4-lcd-control/files/lcd-ctl" >ctl
grep -qx 'INIT=./panel' ctl
cat >panel <<'EOF'
#!/bin/sh
echo "panel $1" >>calls
case "$1" in
    running) [ "$scenario" = active ] ;;
    start) exit 0 ;;
    *) exit 7 ;;
esac
EOF
cat >ubus <<'EOF'
#!/bin/sh
echo "bus $*" >>calls
case "$*" in
    *wait_for*) [ "$scenario" != timeout ] ;;
    *wake*) [ "$scenario" = cold ] || [ "$scenario" = active ] ;;
    *) exit 7 ;;
esac
EOF
chmod +x panel ubus
export PATH="$PWD:$PATH"
scenario=active sh ctl on
if grep -qx 'panel start' calls; then echo 'Started an active panel twice' >&2; exit 1; fi
: >calls
scenario=cold sh ctl on
grep -qx 'panel start' calls
grep -q 'wait_for lvgl' calls
grep -q 'call lvgl wake' calls
: >calls
if scenario=timeout sh ctl on || grep -q 'call lvgl wake' calls; then exit 1; fi
for action in on off idle reload status; do
    if scenario=failed sh ctl "$action"; then echo "Ignored $action failure" >&2; exit 1; fi
done
echo 'LCD control checks passed'
