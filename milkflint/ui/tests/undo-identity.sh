#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/etc/config"
# Only touch the fixture, including the undo notice. Omit sync on the host.
sed -e "s|/etc/|$tmp/etc/|g;s|/tmp/milkflint-undone|$tmp/undone|g" \
    -e 's/system(/simulate(/g' -e '/^const PARENT/i function simulate(cmd) { return cmd[0] == "start-stop-daemon" && access(ARGV[0]+"/fail") ? 1 : 0; }' \
    undo/bin/undo.uc > "$tmp/undo.uc"
sed -e "s|/usr/libexec/milkflint/undo.uc|./undo.uc|g" \
    -e 's/system(/simulate(/g' \
    -e 's/^return {/export const plugin = {/' undo/rpcd.uc > "$tmp/plugin.uc"
cat > "$tmp/test.uc" <<'EOF'
import * as undo from './undo.uc';
import { plugin } from './plugin.uc';
import { writefile } from 'fs';
const rpc = plugin['milkflint.undo'];
function arm(trial) {
	return rpc.arm.call({args:{configs:['network'],seconds:60,trial}});
}
const first=arm(false).id, second=arm(false).id;
assert(first && second && first != second);
assert(rpc.status.call().id === second);
assert(!rpc.confirm.call({args:{}}).in_time);
assert(!rpc.confirm.call({args:{id:first}}).in_time);
undo.undo(first);
assert(undo.load().id === second);
assert(rpc.confirm.call({args:{id:second}}).in_time && !undo.load());
const third=arm(true).id;
assert(!rpc.revert.call({args:{id:second}}).ok);
assert(!rpc.confirm.call({args:{keep:true,id:second}}).in_time);
assert(rpc.confirm.call({args:{id:third}}).trial);
assert(undo.load().id===third && undo.left()>0);
assert(rpc.revert.call({args:{id:third}}).ok && undo.left()==0);
undo.undo(third);
const fourth=arm(true).id;
assert(rpc.confirm.call({args:{keep:true,id:fourth}}).in_time && !undo.load());
writefile(ARGV[0]+'/fail','yes');
const failed=arm(true);
assert(failed.error && !failed.armed && !undo.load());
EOF
(cd "$tmp" && ucode test.uc "$tmp")
