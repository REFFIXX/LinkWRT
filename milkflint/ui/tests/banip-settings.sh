#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/banip"
{
	cat <<'EOF'
let bad='', calls=0, theirs=true;
function system(cmd) { calls++; }
function background(action) { calls++; }
function fail(reason) { return reason; }
function ok(result) { return true; }
function ctx_for() { return {}; }
const b = {
	installed: () => true, router_mode: () => 'router',
	spec: () => ({ options: { ban_debug: {type:'string',apply:'reload'} } }),
	current: () => ({ban_debug:'0'}), check_value: () => null,
	check_milkflint: () => null, sync_wireguard: () => false
};
function cursor() {
	return {
		get: (pkg,s,k) => s=='theirs' ? (theirs ? '1' : null) : '0',
		set: (pkg,s,k,v) => bad!='set-'+pkg,
		delete: (pkg,s,k) => {
			if (bad=='delete') return false;
			if (s=='theirs') theirs=false;
			return true;
		},
		commit: (pkg) => bad!='commit-'+pkg
	};
}
EOF
	sed -n '/^function ours(/,/^}/p; /^function set_options(/,/^}/p; /^function enable(/,/^}/p' rpcd.uc
	cat <<'EOF'
const change = {args: { options: {ban_debug:'1'}, milkflint: {schedule:'weekly'} }};
const toggle = {args: {on:true}};
for (let key in ['set-banip','commit-banip','delete']) {
	bad=key;
	assert(enable(toggle)=='write' && theirs && calls==0);
	assert(set_options(change)=='write' && theirs && calls==0);
}
assert(set_options({args:{options:{ban_debug:null}}})=='write' && calls==0);
for (let key in ['set-milkflint','commit-milkflint']) {
	bad=key;
	assert(set_options(change)=='write' && calls==0);
}
bad='';
assert(enable(toggle) && calls==1 && !theirs);
assert(set_options(change) && calls==2);
EOF
} | ucode -
