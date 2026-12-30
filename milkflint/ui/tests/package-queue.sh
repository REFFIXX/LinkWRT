#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
let fault='', swaps=0, drops=0;
function stat(p) { return {}; }
function writefile(p,value){return length(value) - (fault=='short'?1:0);}
function rename(a,b){swaps++;return fault!='rename';}
function unlink(p){drops++;return fault!='unlink';}
EOF
	sed -n '/^function save(path, rows)/,/^}/p' packages/bin/packages-keep.uc
	cat <<'EOF'
fault='short'; assert(!save('test',['line']) && !swaps && drops==1);
fault='rename'; assert(!save('test',['line']) && swaps==1 && drops==2);
fault='unlink'; assert(!save('test',[]));
fault=''; assert(save('test',['line']) && save('test',[]));
EOF
} | ucode -
export PENDING="$tmp/pending" FAILED="$tmp/failed" PATH="$tmp:$PATH"
printf '#!/bin/sh\nexit 1\n' > "$tmp/apk"
chmod +x "$tmp/apk"
echo 'file local' > "$PENDING"
mkdir "$FAILED"
if sh packages/bin/packages-restore 2>/dev/null; then exit 1; fi
[ "$(cat "$PENDING")" = 'file local' ]
rmdir "$FAILED"
mkdir "$PENDING.new"
if sh packages/bin/packages-restore 2>/dev/null; then exit 1; fi
[ "$(cat "$PENDING")" = 'file local' ]
rmdir "$PENDING.new"
sh packages/bin/packages-restore
[ ! -e "$PENDING" ]
