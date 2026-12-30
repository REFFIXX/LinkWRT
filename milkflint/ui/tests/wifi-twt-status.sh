#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/wifi"
{
	cat <<'EOF'
let writable = false;
function hostapd_state() { return { running:true, conf:'ieee80211ax=1' }; }
function access(path, mode) { return writable && match(path, /\/twt_teardown$/s) && mode=='w'; }
function driver_control() { return "max_flows 16\ntrigger allow"; }
function lsdir() { return []; }
function readfile() { return 'flow sta=02:11:22:33:44:55 id=0'; }
EOF
	sed -n '/^function twt(target)/,/^}/p' rpcd.uc
	cat <<'EOF'
const target = { phy:'phy1' };
let first = twt(target);
assert(first.supported && length(first.agreements) == 1 && first.can_end == false);
writable = true;
assert(twt(target).can_end == true);
EOF
} | ucode -
