# Runs in OpenWrt, from run-plugins.sh: the packages someone added are on the
# list that goes along with an upgrade, and are installed again after it.
# apk is a stand-in here: the container has no internet.
tools=/usr/libexec/milkflint
failed=0
same() { # <what> <got> <want>
	if [ "$2" = "$3" ]; then echo "ok - $1"; else
		echo "not ok - $1"; echo "got:  $2"; echo "want: $3"; failed=1
	fi
}

root=/tmp/router
mkdir -p $root/rom/lib/apk/db $root/rom/etc/init.d $root/rom/etc/apk/keys $root/etc/apk/keys \
	$root/etc/apk/repositories.d $root/etc/init.d $root/etc/rc.d $root/etc/milkflint
printf 'P:base-files\nV:1\n\nP:luci\nV:1\n\nP:sqm-scripts\nV:1\n\n' >$root/rom/lib/apk/db/installed
printf '%s\n' base-files=1738~0d85fd02e30d luci sqm-scripts=1 htop luci-theme-vantage@vantage \
	'nano=8.1-r1' '!busybox-extras' 'tachyon><Q1qj0XxQ+qnzDR/0TdL/hqmTcCJss=' >$root/etc/apk/world
for file in etc/init.d/firewall rom/etc/init.d/firewall etc/init.d/tachyon etc/init.d/htopd etc/rc.d/S95htopd \
	rom/etc/apk/keys/openwrt.pem etc/apk/keys/openwrt.pem etc/apk/keys/vantage.pem \
	rom/etc/apk/repositories.d etc/apk/repositories.d/mine.list; do : >$root/$file; done
kept=$(ucode -e 'import { keep } from "/usr/libexec/milkflint/packages-keep.uc"; print(join(" ", keep("/tmp/router")));')
same "the list, the key and the source go along" "$kept" \
	"/etc/milkflint/packages-added /etc/apk/keys/vantage.pem /etc/apk/repositories.d/mine.list"
same "what was added is on the list" "$(tr '\n' ' ' <$root/etc/milkflint/packages-added)" \
	"package htop package luci-theme-vantage@vantage package nano file tachyon off tachyon "
# with a copy of the file that tachyon came from, and one of an older version
print=$(ucode -e 'print(hexenc(b64dec("qj0XxQ+qnzDR/0TdL/hqmTcCJss=")));')
mkdir -p $root/etc/milkflint/packages
: >$root/etc/milkflint/packages/tachyon-$print.apk
: >$root/etc/milkflint/packages/tachyon-0000000000000000000000000000000000000000.apk
kept=$(ucode -e 'import { keep } from "/usr/libexec/milkflint/packages-keep.uc"; print(join(" ", keep("/tmp/router")));')
same "the copy goes along" "$kept" \
	"/etc/milkflint/packages-added /etc/milkflint/packages/tachyon-$print.apk /etc/apk/keys/vantage.pem /etc/apk/repositories.d/mine.list"
same "and it is on the list as a copy" "$(grep tachyon $root/etc/milkflint/packages-added | tr '\n' ' ')" "copy tachyon $print off tachyon "
same "an older copy is gone" "$(ls $root/etc/milkflint/packages)" "tachyon-$print.apk"
printf 'package waiting\n' >$root/etc/milkflint/packages-pending
printf 'base-files\nluci\n' >$root/etc/apk/world
ucode -e 'import { keep } from "/usr/libexec/milkflint/packages-keep.uc"; keep("/tmp/router");'
same "one that still waits stays on the list" "$(grep package $root/etc/milkflint/packages-added)" "package waiting"
same "the copy of a removed package is gone" "$(ls $root/etc/milkflint/packages)" ""
rm -r $root/etc/milkflint/packages-pending $root/etc/milkflint/packages
ucode -e 'import { keep } from "/usr/libexec/milkflint/packages-keep.uc"; print(join(" ", keep("/tmp/router")));' >/tmp/kept
same "nothing added, no list" "$(cat /tmp/kept; ls $root/etc/milkflint)" ""

# after the upgrade
bin=/tmp/packages-bin
mkdir -p $bin /tmp/state /etc/init.d
cat >$bin/apk <<'A'
#!/bin/sh
# apk [--wait n] update | add -- <name> | info -e <name>
[ "$1" != --wait ] || shift 2
case "$1" in
update) echo >>/tmp/state/updates; [ "$(wc -l </tmp/state/updates)" -gt 1 ] ;;
info) [ -f "/tmp/state/has-$3" ] ;;
add) case "$3" in
	gone@vantage) echo "ERROR: gone (no such package)"; exit 1 ;;
	slow) [ "$(wc -l </tmp/state/updates)" -gt 1 ] || { echo "ERROR: no answer"; exit 1; } ;;
	esac
	# add [--allow-untrusted] [--no-network] -- <name or file>
	case "$*" in
	*copied-*) echo "$*" >>/tmp/state/copied; exit ;;
	*needy-*--no-network*|*--no-network*needy-*) echo "ERROR: no internet"; exit 1 ;;
	*needy-*) echo needy >>/tmp/state/copied; exit ;;
	esac
	echo "$3" >>/tmp/state/added; : >"/tmp/state/has-${3%%@*}" ;;
esac
A
printf '#!/bin/sh\necho "default via 192.0.2.1"\n' >$bin/ip
printf '#!/bin/sh\n' >$bin/logger
cat >/etc/init.d/quiet <<'Q'
#!/bin/sh
case "$1" in enabled) [ ! -f /tmp/state/quiet-off ] ;; disable) : >/tmp/state/quiet-off ;; esac
Q
chmod +x $bin/* /etc/init.d/quiet
cat >/tmp/state/pending <<'P'
package here
package theme@vantage
package slow
package gone@vantage
package kmod-extra
package kmod-present
package miss@
package extra@tags@twice
package reject@tag;extra
package bad;reboot
file fromfile
copy copied 1111111111111111111111111111111111111111
copy needy 2222222222222222222222222222222222222222
copy nofile 3333333333333333333333333333333333333333
copy bad ../../../tmp/x
off quiet
P
: >/tmp/state/has-here
: >/tmp/state/has-kmod-present
mkdir -p /tmp/state/copies
: >/tmp/state/copies/copied-1111111111111111111111111111111111111111.apk
: >/tmp/state/copies/needy-2222222222222222222222222222222222222222.apk
COPIES=/tmp/state/copies PATH=$bin:$PATH PENDING=/tmp/state/pending FAILED=/tmp/state/failed PAUSE=1 timeout=20 sh $tools/packages-restore
same "they are installed, one that is here is not" "$(tr '\n' ' ' </tmp/state/added)" "theme@vantage slow "
same "the reasons for the others" "$(tr '\t\n' '= ' </tmp/state/failed)" \
	"fromfile=file nofile=file kmod-extra=kernel gone@vantage=ERROR: gone (no such package) "
same "a copy is installed without the internet, or with it when it needs more" "$(cat /tmp/state/copied)" \
	"add --allow-untrusted --no-network -- /tmp/state/copies/copied-1111111111111111111111111111111111111111.apk
needy"
same "the work is done" "$(ls /tmp/state/pending 2>/dev/null)" ""
same "a service that was off stays off" "$(ls /tmp/state/quiet-off)" /tmp/state/quiet-off
rm -f /etc/init.d/quiet

mkdir -p /etc/milkflint
printf 'gone@vantage\tERROR: gone\nfromfile\tfile\nkmod-extra\tkernel\n' >/etc/milkflint/packages-failed
same "status says what is missing" "$(ubus call milkflint.packages restore_status | tr -d ' \n\t' | grep -o '"failed":.*')" \
	'"failed":[{"name":"gone","reason":"ERROR:gone"},{"name":"fromfile","reason":"file"},{"name":"kmod-extra","reason":"kernel"}]}'
ubus call milkflint.packages restore '{"again":true}' >/dev/null
same "retry keeps the tag" "$(cat /etc/milkflint/packages-pending)" "package gone@vantage"
same "manual steps survive retry" "$(tr '\t\n' '= ' </etc/milkflint/packages-failed)" "fromfile=file kmod-extra=kernel "
ubus call milkflint.packages restore '{"again":false}' >/dev/null
same "dismiss clears only failed rows" "$(ls /etc/milkflint/packages-failed 2>/dev/null)" ""
same "dismiss leaves pending work" "$(cat /etc/milkflint/packages-pending)" "package gone@vantage"
printf 'second\tERROR: missing\n' >/etc/milkflint/packages-failed
ucode -e 'import { retry } from "/usr/libexec/milkflint/packages-keep.uc"; assert(retry());'
same "an active list is not rewritten" "$(cat /etc/milkflint/packages-pending)" "package gone@vantage"
same "other errors wait until the worker finishes" "$(cat /etc/milkflint/packages-failed | cut -f1)" "second"
rm -f /etc/milkflint/packages-failed /etc/milkflint/packages-pending

# From a file, with the real apk: a package of 255 bytes with one text file.
ask() { ubus -t 120 call milkflint.packages "$@" | tr -d '\n\t'; }
upload() { echo "$1" | ucode -e 'import { stdin, writefile } from "fs"; writefile("/tmp/milkflint-package.apk", b64dec(trim(stdin.read("all"))));'; }
world=$(cat /etc/apk/world)
# what the firmware has, as on a router
mkdir -p /rom/lib/apk/db
cp /lib/apk/db/installed /rom/lib/apk/db/installed
upload QURCZHN0cdIrSM5Ot2BkAAMNRoYHbFVVuiVFlWyGeka6RYZsIUWVCrmpbHn5iUXJGcy+niEsRfn5JUC1LED8lpFBQIOBoQGEmSFGMBgwMDxgLi0uAvF9gOIgPlNVlcKMV3n+ivn6W7bN/z/byqVFxyIjZ1nr56+xR3pi7TcKVD9RfWiQDTJzCZKZbEB+DJBuAZnJwCDQwMCgEA/kswPN10/KzGMCyk8ByoH0rYHatQWIRX4uv78wI9Q1f17NvgzzX26MUVct1YFqeIGYA6iOH4jPALEYEMsCsQoQM2ABIDtBZjsAzQwA4j0QdzA8AdISwLDih/obFHwZmVwMAA==
same "a file is installed, and kept" "$(ask install_file | grep -o '"name":.*')" '"name": "zz-try","version": "1.2-r1","copy": true}'
print=f9a7dfa16855456f9e7cbe6837fa46015ad53927
same "the copy is of this version" "$(ls /etc/milkflint/packages)" "zz-try-$print.apk"
same "the upload is gone" "$(ls /tmp/milkflint-package.apk 2>/dev/null)" ""
same "the page knows that it comes back" "$(ask restore_status | tr -d ' ' | grep -o '{"name":"zz-try"[^}]*}')" '{"name":"zz-try","file":true,"copy":true}'
same "it can be removed" "$(ask list | grep -o '"name": "zz-try"[^}]*' | grep -o '"locked": [a-z]*')" '"locked": false'
apk del zz-try >/dev/null 2>&1
printf 'copy zz-try %s\n' $print >/etc/milkflint/packages-pending
sh $tools/packages-restore
same "it is back after an upgrade" "$(apk info -e zz-try; ls /etc/milkflint/packages-pending /etc/milkflint/packages-failed 2>/dev/null)" "zz-try"
ask remove '{"name":"zz-try"}' >/dev/null
same "removed, and its copy too" "$(apk info -e zz-try; ls /etc/milkflint/packages)" ""
same "nothing else changed" "$(cat /etc/apk/world)" "$world"
# The same file with apk itself, as over SSH or by the installer of a program: apk's hook keeps the copy.
upload QURCZHN0cdIrSM5Ot2BkAAMNRoYHbFVVuiVFlWyGeka6RYZsIUWVCrmpbHn5iUXJGcy+niEsRfn5JUC1LED8lpFBQIOBoQGEmSFGMBgwMDxgLi0uAvF9gOIgPlNVlcKMV3n+ivn6W7bN/z/byqVFxyIjZ1nr56+xR3pi7TcKVD9RfWiQDTJzCZKZbEB+DJBuAZnJwCDQwMCgEA/kswPN10/KzGMCyk8ByoH0rYHatQWIRX4uv78wI9Q1f17NvgzzX26MUVct1YFqeIGYA6iOH4jPALEYEMsCsQoQM2ABIDtBZjsAzQwA4j0QdzA8AdISwLDih/obFHwZmVwMAA==
# another test can have turned it off
uci -q delete milkflint.packages; uci commit milkflint
mkdir -p /lib/apk/commit_hooks.d "/tmp/some'where; it"
cp $tools/packages-apk-hook /lib/apk/commit_hooks.d/milkflint-packages
mv /tmp/milkflint-package.apk "/tmp/some'where; it/zz.apk"
(cd "/tmp/some'where; it" && apk add --allow-untrusted ./zz.apk) >/dev/null 2>&1
same "a file that apk itself installed is kept too" "$(ls /etc/milkflint/packages)" "zz-try-$print.apk"
same "and it comes back" "$(ask restore_status | tr -d ' ' | grep -o '{"name":"zz-try"[^}]*}')" '{"name":"zz-try","file":true,"copy":true}'
rm /etc/milkflint/packages/*
uci set milkflint.packages=packages; uci set milkflint.packages.restore=0; uci commit milkflint
apk add --allow-untrusted "/tmp/some'where; it/zz.apk" >/dev/null 2>&1; apk del zz-try >/dev/null 2>&1; apk add --allow-untrusted "/tmp/some'where; it/zz.apk" >/dev/null 2>&1
same "not when packages do not come back" "$(apk info -e zz-try; ls /etc/milkflint/packages)" "zz-try"
uci delete milkflint.packages; uci commit milkflint
apk del zz-try >/dev/null 2>&1
rm -r /lib/apk/commit_hooks.d/milkflint-packages "/tmp/some'where; it"
# The older format of apk 2, as the package of Tachyon: apk installs it, and its world has the fingerprint.
older=H4sIAAAAAAAC/+2US07DMBCGs84pcoEmM47tOEiV6AaKimilcoHxi6A+FbuocHockJBYsAwSot/GM99IM6vfZVVW1ys6zx1Z12ejAJ/89AIC/6o/PAJDyIpz9gucQqQ+nc/+J1IVs9Vi8rhc3q9L0zmzCadduZ7PcCo8kPbga20ByTBP3CpuBfKm1ZrXtUTDwbk8u/BnKVeL27uHm+WYN4ZQS85/zD8T+D3/0ADHrIBL/kfnuHna084V0+KwtSG+bl2e1Ivrk2EllHzS42CsCyYpKqILMT/129R0MR6vquqcU2+61O8PQ5GH57dhH4PcUqSOwjDTHmUNNRet4lDrRnomG4Mu4ZXzXjROt1wita1tGVNAyhsUVpMSDfPm8smMwztS4JSHAAgAAB+LCAAAAAAAAv/t1E0LgjAYwPGd+xRG53QvzXkJ8iYUKNgXULdhZAnOQX37hocg8Wov9PwuG148/Pc81nQBmhl2BOfD6YzPiXvIeYg8jt7Amr7o3C/Rf7Kuf3m6Bt/VXzAK/d/CD/xglxW3RBVSdfP1n+j+bE7w5rU/wZRg5N2g/+zCyIuz/fqYpofcr2pVnY29+HkSk62mshSUs0gWpaRKCaZYqLX7KLAk5UZzLSXXeoHAz+//tpGmvzfqI/ufstH8E4Ld/scw/7NbLYf8pl6oqm499wxgnAEA4B88APNmFukAEAAA
print=7cb570c20cdb08f834a2f9d29c55c3186bffb9af
upload $older
same "a file in the older format is installed, and kept" "$(ask install_file | grep -o '"name":.*')" '"name": "oldstyle","version": "2.0.4-r1","copy": true}'
same "its copy has the fingerprint of apk" "$(ls /etc/milkflint/packages)" "oldstyle-$print.apk"
same "and it comes back" "$(ask restore_status | tr -d ' ' | grep -o '{"name":"oldstyle"[^}]*}')" '{"name":"oldstyle","file":true,"copy":true}'
apk del oldstyle >/dev/null 2>&1
printf 'copy oldstyle %s\n' $print >/etc/milkflint/packages-pending
sh $tools/packages-restore
same "it is back after an upgrade" "$(oldstyle; ls /etc/milkflint/packages-pending /etc/milkflint/packages-failed 2>/dev/null)" "old"
ask remove '{"name":"oldstyle"}' >/dev/null
same "removed, and its copy too" "$(apk info -e oldstyle; ls /etc/milkflint/packages)" ""
upload $older
cp $tools/packages-apk-hook /lib/apk/commit_hooks.d/milkflint-packages
mv /tmp/milkflint-package.apk /tmp/tachyon-v2.apk
apk add --allow-untrusted /tmp/tachyon-v2.apk >/dev/null 2>&1
same "one that apk itself installed is kept too" "$(ls /etc/milkflint/packages)" "oldstyle-$print.apk"
rm /lib/apk/commit_hooks.d/milkflint-packages /tmp/tachyon-v2.apk
ask remove '{"name":"oldstyle"}' >/dev/null
upload QURCZHN0cdIrSM5Ot2BkAAMNRoYH7Nm5+Sm6VVVshnpGukWGbCFFlQq5qWx5+YlFyRnMvp4hLEX5+SUMDCxA9W8ZGQQ0GRgaQJgZYgSDAQPDA+bS4iIQ3wcoDuIzVVUpzHiV56+Yr79l2/z/s61cWnQsMnKWtX7+GnukJ9Z+o0D1E9WHBtkgM5cgmckG5McA6RaQmQwMAg0MDArxQD470Hz9pMw8JqD8FKAcSN8aqF1bgFikXla5ecKzqWEJW6fu4jzlMi+0e1kvUA0vEHMA1QkA8RkgFgdiOSBWBWIGLABkJ8hsB6CZAUC8B+IOhidAWgIYVvxQf4OCLyOTiwEA
same "a kernel module is refused" "$(ask install_file | grep -c 'Blocked')$(apk info -e kmod-zz)" 1
upload QURCZHN0cdIrSM5OD2FkAAMXRoYHbFVVuimpBYyGjClsefmJRckZzL6eIZx5+SW6JRmpRalMQHVyDAwNIFqDgeEBS1F+fgmQzQLEbxkZBCyAciDMDDGSwQGohrm0uAjEjwGKg/hMVVUKM17l+Svm62/ZNv//bCuXFh2LjJxlrZ+/xh7pibXfKFD9RPWhQTbIzCVIZrIB+TlAegrITAYGgQkMDAr5QD470Hz9pMw8kJuWgNwEpPdA7ToCxCJeW/3/RifMvCfh+trM4/DGJa9ECkWBagSAmAOojh+I7wCxIBALA7EUEDNgAcwQLWBgALUnAEgnAPEZiJsYvgBpE2A4gtTwQ8MBFLwZmVwMAA==
same "apk says what is missing" "$(ask install_file | grep -c 'not-there')$(ls /etc/milkflint/packages)" 1
upload "$(echo 'an old ipk' | ucode -e 'import { stdin } from "fs"; print(b64enc(stdin.read("all")));')"
same "another file is refused" "$(ask install_file | grep -c 'not a package for this router')" 1
same "without a file it says so" "$(ask install_file | grep -c 'did not arrive')" 1
exit $failed
