#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/cloudflared"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
sed -e "s|/tmp/|$dir/|g" -e "s|/var/run/|$dir/|g" bin/cloudflared-install >"$dir/install"
cat > "$dir/apk" <<'STUB'
#!/bin/sh
echo test >>"$record"
echo mock
exit "$code"
STUB
chmod +x "$dir/apk"
export record="$dir/record" code=1 PATH="$dir:$PATH"
out="$dir/milkflint-cloudflared-install.log"
touch "$out"
chmod 0644 "$out"
sh "$dir/install" --no-restart
[ "$(stat -c %a "$out")" = 600 ] && grep -q mock "$out"
code=0
sh "$dir/install" --no-restart
[ ! -e "$out" ]
mkdir "$out"
: >"$record"
if sh "$dir/install" --no-restart; then exit 1; fi
[ ! -s "$record" ]
