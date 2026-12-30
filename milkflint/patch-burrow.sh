#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-only
set -eu

cd "$(dirname "$0")/.."
apply_feed() {
	feed=feeds/$1
	if [ ! -e "$feed/.git" ]; then
		echo "Missing $feed. Run ./scripts/feeds update -a first." >&2
		exit 1
	fi
	patches="$PWD/package/milkflint/patches/feeds-${2:-$1}"
	set --
	for patch in "$patches"/*.patch; do
		if ! git -C "$feed" apply --reverse --check "$patch" 2>/dev/null; then
			set -- "$@" "$patch"
		fi
	done
	[ "$#" -gt 0 ] || return 0
	git -C "$feed" apply --check "$@"
	git -C "$feed" apply "$@"
}

apply_feed burrow
apply_feed logviewer
apply_feed packages packages/mwan3
apply_feed packages packages/tailscale
apply_feed packages

# This feed ships the app at its root. Give the scanner a package
# directory without moving tracked files or keeping a second copy.
feed=feeds/logviewer
pkg=$feed/luci-app-log-viewer
mkdir -p "$pkg"
for entry in Makefile LICENSE VERSION root src htdocs; do
	test -e "$feed/$entry"
	if [ ! -L "$pkg/$entry" ]; then
		ln -s "../$entry" "$pkg/$entry"
	fi
done
./scripts/feeds update -i logviewer
grep -q 'Package: luci-app-log-viewer' feeds/logviewer.index

# Keep the patch selection in sync with the overlays in targets/.
for path in utils/glinet-panel-ui utils/ucode-mod-lvgl net/mesh11sd net/nfs-kernel-server net/samba4 net/sqm-scripts net/usteer; do
	source=package/milkflint/patches/feeds-packages/${path##*/}
	if [ "$path" = net/usteer ] && [ ! -d "$source" ]; then
		continue
	fi
	dest=feeds/packages/$path/patches
	test -f "feeds/packages/$path/Makefile"
	mkdir -p "$dest"
	cp "$source"/*.patch "$dest/"
done

grep -q '^PKG_NAME:=dnsproxy$' package/milkflint/dnsproxy/Makefile
# A build without a screen also omits libdrm and its headers.
if grep -qx '# CONFIG_FFMPEG_V4L2_M2M is not set' "targets/${LINKWRT_BOARD:-gl-be14000}/diffconfig"; then
	rm -f feeds/packages/multimedia/ffmpeg/patches/140-vf-deinterlace-v4l2m2m.patch
fi
