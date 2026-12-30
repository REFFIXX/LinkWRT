#!/bin/sh
# Runs the USB modem plugin in OpenWrt in Docker, on Linux or a Mac:
#   milkflint/router-tests/run-modem.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
features=$here/../../package/milkflint/milkflint-ui/files/features

docker build -t milkflint-router-tests --target fast - <"$here/Dockerfile"
. "$here/fixtures.sh"
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
modem_fixtures "$fixture" "$here"
# SYS_ADMIN: to mount something that has the name of a USB disk
docker run --rm --network none --tmpfs /sys --cap-add SYS_ADMIN --security-opt apparmor=unconfined \
	-v "$fixture/modem:/fixtures:ro" \
	-v "$fixture/modem/net:/sys/class/net:ro" \
	-v "$fixture/modem/usb:/sys/bus/usb/devices:ro" \
	-v "$features/modem/rpcd.uc:/usr/share/rpcd/ucode/milkflint-modem:ro" \
	-v "$features/modem/bin:/usr/libexec/milkflint:ro" \
	-v "$features/../boards:/usr/share/milkflint/boards:ro" \
	-v "$features:/features:ro" \
	-v "$here:/tests:ro" \
	milkflint-router-tests ash /tests/modem.sh
