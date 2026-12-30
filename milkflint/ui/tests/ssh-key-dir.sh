#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features/ssh"
{
	cat <<'EOF'
let written=0, permit=false;
const KEYS_DIR='/fixture',KEYS='/fixture/keys',MAX_BYTES=65536;
function mkdir(dir,mode){}
function read_keys(){return '';}
function password_auth_on(){return true;}
function writefile(tmp,data){written++;return length(data);}
function chmod(path,mode){return path!=KEYS_DIR || permit;}
function rename(a,b){return true;}
function system(cmd){return 0;}
function unlink(file){}
EOF
	sed -n '/^function fail(/,/^}/p; /^function public_key_lines(/,/^}/p; /^function set_keys(/,/^}/p' rpcd.uc
	cat <<'EOF'
const request={args:{text:'',before:''}};
assert(set_keys(request).error=='write' && written==0);
permit=true;
assert(set_keys(request).saved && written==1);
EOF
} | ucode -
