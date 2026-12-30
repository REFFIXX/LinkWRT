#!/usr/bin/env bash
# Builds the images for the VM test into OUT: new.img.gz of this checkout, and
# old.img.gz of the release before it, for the upgrade test. For the
# self-hosted runner (.github/workflows/vm-test.yml), which keeps the build caches.
#   milkflint/vm-tests/build-images.sh OUT
set -euo pipefail

src=$(git rev-parse --show-toplevel)
out=$(mkdir -p "$1" && cd "$1" && pwd)
board=${LINKWRT_BOARD:-gl-be14000}
cache=$HOME/linkwrt-cache
kept=$cache/vm
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for path in new.img.gz old.img.gz old.txt; do
	if [ -e "$out/$path" ] || [ -L "$out/$path" ]; then
		echo "VM output already exists: $out/$path" >&2
		exit 1
	fi
done
mkdir -p "$cache/dl" "$cache/ccache-vm" "$kept"

# build COMMIT IMAGE
build() {
	local tree
	tree=$(mktemp -d "$work/tree.XXXXXX")
	git clone -q --no-checkout --local "$src" "$tree"
	cd "$tree"
	git checkout -q --detach "$1"
	ln -sfn "$cache/dl" dl
	ln -sfn "$cache/ccache-vm" .ccache
	CCACHE_DIR=$cache/ccache-vm ccache -M 10G >/dev/null
	for step in "Feeds (packages / luci / …)" "Bundle offline GeoIP + ASN (DB-IP Lite, CC BY 4.0)"; do
		echo "::group::$step"
		python3 scripts/workflow-step.py build-firmware.yml "$step" >"$work/step.sh"
		GITHUB_WORKSPACE=$tree bash -eo pipefail "$work/step.sh"
		echo "::endgroup::"
	done
	config=targets/$board/diffconfig
	# MilkFlint4, before it was LinkWRT
	[ -f "$config" ] || config=milkflint/diffconfig
	python3 "$src/milkflint/vm-tests/vm-config.py" make "$config" >.config
	make defconfig >/dev/null
	python3 "$src/milkflint/vm-tests/vm-config.py" check "$config" .config
	echo "::group::make"
	CCACHE_COMPILERCHECK="%compiler% -v" make -j"$(nproc)" world V=s >"$work/build.log" 2>&1 || {
		echo "::endgroup::"
		grep -nE 'ERROR: |Error [0-9]+$' "$work/build.log" | head -n 20 || true
		tail -n 60 "$work/build.log"
		exit 1
	}
	echo "::endgroup::"
	cp bin/targets/x86/64/*-generic-squashfs-combined.img.gz "$2"
}

# The release before this commit. Its image is built once, and then kept.
here=$(git -C "$src" describe --tags --exact-match --match 'v*' HEAD 2>/dev/null || true)
# Not a tag of this same version: v4.0.1 next to v4.0.1-gl-mt6000 is no release before it.
same=${here%%-gl-*}
old=$(git -C "$src" describe --tags --abbrev=0 --match 'v*' ${same:+--exclude "$same" --exclude "$same-gl-*"} "${here:-HEAD}${here:+^}" 2>/dev/null || true)
commit=$old
# Before the first release here, the upgrade is from the last LinkWRT.
if [ -z "$old" ]; then
	read -r old commit < <(grep -v '^#' "$src/milkflint/vm-tests/upgrade-from.txt")
	git -C "$src" cat-file -e "$commit^{commit}" || { echo "::error::$commit is not in this history"; exit 1; }
fi
echo "Upgrade test: $old to ${here:-$(git -C "$src" rev-parse --short HEAD)}"
if [ ! -s "$kept/$old.img.gz" ]; then
	build "$(git -C "$src" rev-parse "$commit^{commit}")" "$work/old.img.gz"
	mv "$work/old.img.gz" "$kept/$old.img.gz"
fi
build "$(git -C "$src" rev-parse HEAD)" "$work/new.img.gz"
[ -z "$here" ] || cp "$work/new.img.gz" "$kept/$here.img.gz"
cp "$kept/$old.img.gz" "$out/old.img.gz"
mv "$work/new.img.gz" "$out/new.img.gz"
echo "$old" >"$out/old.txt"
ls -l "$out"
