#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/mesh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sed "s|/etc/config/|$tmp/|g" uci-defaults > "$tmp/seed"
uci() {
	case "$*" in
		'-q get milkflint.mesh.seeded') echo "$seeded" ;;
		'-q show mesh11sd.setup'|'-q get milkflint.mesh') return 0 ;;
		'-q get mesh11sd.setup.auto_config') echo "$auto" ;;
		'-q get mesh11sd.setup.enabled') echo "$enabled" ;;
		'-q get mesh11sd.setup.portal_detect') echo 5 ;;
		'set mesh11sd.setup.auto_config=0') auto=0; echo auto >> "$tmp/writes" ;;
		'set mesh11sd.setup.enabled='*) echo "$*" >> "$tmp/writes" ;;
		'commit mesh11sd') return 0 ;;
		'-q batch') cat > "$tmp/batch" ;;
		*) echo "Unexpected command: $*" >&2; exit 1 ;;
	esac
}
check() { : > "$tmp/writes"; (. "$tmp/seed"); }
enabled= auto= seeded=
check
grep -qx auto "$tmp/writes"
grep -qx 'set mesh11sd.setup.enabled=0' "$tmp/writes"
grep -q 'set milkflint.mesh.seeded' "$tmp/batch"
auto=2
check
grep -qx 'set mesh11sd.setup.enabled=1' "$tmp/writes"
enabled=0
check
[ ! -s "$tmp/writes" ]
enabled=1 auto=1
check
[ ! -s "$tmp/writes" ]
seeded=1 enabled= auto=
check
[ ! -s "$tmp/writes" ]
