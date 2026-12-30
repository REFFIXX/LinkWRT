#!/bin/sh
# Test only the legacy export migration. Never read or edit the host's exports.
set -eu
top=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
source_file="$top/package/milkflint/milkflint-ui/files/features/usb-share/uci-defaults"
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cd "$d"
sed -n '/^if .*head -n 1 \/etc\/exports/,$p' "$source_file" |
    sed 's@/etc/exports@./exports@g; s@/etc/init.d/nfsd@echo@g' >migrate
grep -q 'head -n 1 ./exports' migrate
if grep -q '/etc/' migrate; then exit 1; fi
cat >legacy <<'EOF'
# MilkFlint USB shares. Rewritten when sharing is saved.
/mnt/sda1 *(rw,sync,no_subtree_check,insecure)
"/mnt/USB Disk/Photos" *(ro,sync,no_subtree_check,insecure)
EOF
cat >manual <<'EOF'
# A private export
/mnt/photos 192.0.2.1(ro)
/srv/share *(rw,sync,no_subtree_check,insecure)
EOF
cat legacy manual >exports
sh migrate
cmp manual exports
sh migrate
cmp manual exports
cp legacy exports
sh migrate
[ ! -s exports ]
{ echo '# MilkFlint USB shares custom'; cat manual; } >similar
cp similar exports
sh migrate
cmp similar exports
echo 'NFS migration checks passed'
