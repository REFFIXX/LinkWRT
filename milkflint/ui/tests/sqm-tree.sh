#!/bin/sh
# Apply precisely the feed overlays used in the image. No network access.
set -eu
dest=$1
patches=$(dirname "$0")/../../../package/milkflint/patches/feeds-packages/sqm-scripts
test -f "${SQM_SCRIPTS_SOURCE:?}/src/start-sqm"
mkdir "$dest"
cp -R "$SQM_SCRIPTS_SOURCE/." "$dest/"
for p in "$patches"/*.patch; do
    patch --batch --forward -s -p1 -F0 -d "$dest" < "$p"
done
