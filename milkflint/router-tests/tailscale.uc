// Run the actual RPC handlers with a local service and no Tailscale account.
'use strict';

import { readfile, writefile, chmod, mkdir } from 'fs';
const dir = ARGV[0];
assert(mkdir(dir), 'expected an empty directory for the Tailscale tests');
function tool(name, body) {
	const path = dir + '/' + name;
	writefile(path, '#!/bin/sh\ncd "' + dir + '" || exit 1\n' + body + '\n');
	chmod(path, 0700);
}

tool('service', 'case "$1" in\n' +
	'enable) touch enabled;; enabled) test -e enabled;; running) test -e running;; start) touch running;;\n' +
	'stop) rm -f running;; disable) rm -f enabled;; esac');
tool('tailscale', 'case "$1" in\n' +
	'status) cat status;; up) cat up;; logout) test -e allow_logout;; esac');
let code = readfile(ARGV[1]);
code = replace(code, '/usr/sbin/tailscale', dir + '/tailscale');
code = replace(code, '/etc/init.d/tailscale', dir + '/service');
code = replace(code, '[ -S /var/run/tailscale/tailscaled.sock ]', '[ -e "' + dir + '/running" ]');
assert(index(code, '/etc/init.d/tailscale') < 0, 'use only the test service');
assert(index(code, '/usr/libexec/milkflint/limit') >= 0, 'use the packaged command timeout');
const rpc = loadstring(code)()['milkflint.tailscale'];
const status = rpc.status.call;
const login = rpc.login.call;

writefile(dir + '/status', '{"BackendState":"NeedsLogin"}');
assert(status().state == 'off', 'service should start disabled');
assert(!rpc.set_enabled.call({ args: { enabled: true } }).failed, 'enable service');
assert(status().state == 'login', 'waiting for sign-in');
writefile(dir + '/up', '{"Error":"See https://example.com/help"}');
assert(login().failed && login().url == '', 'a help link is not a sign-in link');
const url = 'https://control.example.com/a/abc?a=1&b=2';
writefile(dir + '/up', '{\n  "AuthURL": "https://control.example.com/a/abc?a=1\\u0026b=2"\n}\n{"BackendState":"NeedsLogin"}');
assert(login().url == url, 'read the URL from a separate sign-in record');
for (let raw in ['http://example.com', 'https://alice@example.com', 'https://a.example/ bad', 'https://a.example\\bad']) {
	writefile(dir + '/status', sprintf('%J', { BackendState: 'NeedsLogin', AuthURL: raw }));
	assert(status().url == '', 'invalid sign-in link');
}
writefile(dir + '/status', sprintf('%J', { BackendState: 'NeedsLogin', AuthURL: url }));
assert(status().url == url, 'status can provide a sign-in link');
writefile(dir + '/status', sprintf('%J', { BackendState: 'NeedsMachineAuth', AuthURL: url }));
assert(status().state == 'approval' && status().url == '', 'waiting for device approval');
writefile(dir + '/status', sprintf('%J', { BackendState: 'Running', AuthURL: url, Self: { DNSName: 'router.example.', TailscaleIPs: ['fd00::1', '100.64.0.2'] } }));
const live = status();
assert(live.state == 'connected' && live.name == 'router.example' && live.ip == '100.64.0.2' && live.url == '', 'joined network');
assert(rpc.logout.call().failed, 'failed sign-out');
assert(!rpc.set_enabled.call({ args: { enabled: false } }).failed && status().state == 'off', 'stop service');
print('ok - Tailscale sign-in, approval and service state\n');
