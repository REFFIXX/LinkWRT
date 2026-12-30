#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/luci-access"
{
	sed -n '/^const LANG_/p' rpcd.uc
	cat <<'EOF'
let which='another', installs=0;
function readfile(file){
	if(file==LANG_PID)return '123';
	if(file==LANG_OUT)return '';
	assert(file=='/proc/123/cmdline');
	return '/bin/sh'+chr(0)+which+chr(0);
}
function cursor(){return {get:()=>'auto'};}
function unlink(file){}
function system(cmd){installs++;return 1;}
EOF
	sed -n '/^function language(/,/^}/p' rpcd.uc
	echo 'const rpc={'
	sed -n '/^[[:space:]]*set_language: {/,/^[[:space:]]*apps: {/p' rpcd.uc | sed '$d'
	cat <<'EOF'
};
function install(code){return rpc.set_language.call({args:{code}});}
assert(!language().busy);
assert(install('zz').error && installs==0);
which=LANG_WORKER;
assert(language().busy && install('de').busy && installs==0);
which='another';
assert(install('pt-br').error && installs==1);
EOF
} | ucode -
