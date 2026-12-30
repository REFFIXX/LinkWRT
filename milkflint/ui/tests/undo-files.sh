#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/etc/config"
# Only touch the fixture, including the undo notice. Omit sync on the host.
sed -e "s|/etc/|$tmp/etc/|g;s|/tmp/milkflint-undone|$tmp/undone|g" \
    -e 's/system(/simulate(/g' -e '/^const PARENT/i function simulate(cmd) { return 0; }' \
    undo/bin/undo.uc > "$tmp/undo.uc"
cat > "$tmp/files.uc" <<'EOF'
import { readfile, writefile, unlink, mkdir, access } from 'fs';
import * as undo from './undo.uc';
const dir = ARGV[0] + '/etc/config/';
writefile(dir+'empty','');
writefile(dir+'known','prior');
assert(undo.arm(['absent','empty','known'],60,true) != null);
writefile(dir+'absent','new');
unlink(dir+'empty');
writefile(dir+'known','different');
assert(length(undo.undo()) == 3);
assert(!access(dir+'absent') && readfile(dir+'empty') === '' && readfile(dir+'known') == 'prior');
assert(json(readfile(undo.UNDONE)).trial);
mkdir(dir+'unreadable');
assert(undo.arm(['unreadable'],60) == null && undo.load()==null);
EOF
(cd "$tmp" && ucode files.uc "$tmp")
