// Tailscale. The package is in the image; the daemon stays off until this
// page turns it on. Login tells Tailscale not to replace the router's DNS
// and not to accept other nodes' routes. Exit node and subnet routes stay
// on the command line.
'use strict';

import { access, popen } from 'fs';

function sh(cmd) {
	const p = popen(cmd, 'r');
	if (!p)
		return '';
	const v = trim(p.read('all') ?? '');
	p.close();
	return v;
}

function installed() {
	return access('/usr/sbin/tailscale', 'x') == true;
}

function service_enabled() {
	return system('/etc/init.d/tailscale enabled >/dev/null 2>&1') == 0;
}

function running() {
	// Not pidof: the command `tailscale` is the same file, so it finds that too.
	return system('/etc/init.d/tailscale running >/dev/null 2>&1') == 0;
}

function https_url(text) {
	if (type(text) != 'string' || !match(text, /^https:\/\/[^\/@?#\\[:space:]]+([\/?#][^\\[:space:]]*)?$/s))
		return '';
	return text;
}

// With --json, up prints a login record and then a result record.
// The first record can span several lines. Ignore help links in Error.
function login_url(text) {
	try {
		const first = split(text, /\n[ \t]*\{/)[0];
		const data = json(first);
		if (type(data) == 'object')
			return https_url(data.AuthURL);
	}
	catch (e) {}
	return '';
}

function first_ip(ips) {
	if (type(ips) != 'array')
		return '';
	let v6 = '';
	for (let ip in ips) {
		if (type(ip) != 'string' || ip == '')
			continue;
		if (match(ip, /^\d+\.\d+\.\d+\.\d+$/s))
			return ip;
		if (v6 == '')
			v6 = ip;
	}
	return v6;
}

function read_state() {
	const raw = sh('/usr/libexec/milkflint/limit 4 tailscale status --json 2>/dev/null');
	let data = null;
	if (raw != '') {
		try {
			data = json(raw);
		}
		catch (e) {
			data = null;
		}
	}
	let state = 'starting';
	let name = '';
	let ip = '';
	let url = '';
	if (type(data) == 'object') {
		const backend = data.BackendState ?? '';
		if (backend == 'Running')
			state = 'connected';
		else if (backend == 'NeedsLogin')
			state = 'login';
		else if (backend == 'NeedsMachineAuth')
			state = 'approval';
		else if (backend == 'Stopped')
			state = 'stopped';
		if (state == 'login')
			url = https_url(data.AuthURL ?? '');
		const self = data.Self;
		if (type(self) == 'object') {
			const dns = self.DNSName ?? '';
			if (type(dns) == 'string' && dns != '')
				name = replace(dns, /\.$/, '');
			else if (type(self.HostName) == 'string')
				name = self.HostName;
			ip = first_ip(self.TailscaleIPs);
		}
		if (ip == '')
			ip = first_ip(data.TailscaleIPs);
	}
	return { state, name, ip, url };
}

function status() {
	const have_cli = installed();
	const on = have_cli && service_enabled();
	const active = have_cli && running();
	let state = 'off';
	let name = '';
	let ip = '';
	let url = '';
	if (on && active) {
		const live = read_state();
		state = live.state;
		name = live.name;
		ip = live.ip;
		url = live.url;
	} else if (on) {
		state = 'stopped';
	}
	return {
		installed: have_cli,
		enabled: on,
		running: active,
		state,
		name,
		ip,
		url,
	};
}

function ensure_started() {
	if (!service_enabled() && system('/etc/init.d/tailscale enable >/dev/null 2>&1') != 0)
		return false;
	if (running())
		return true;
	if (system('/etc/init.d/tailscale start >/dev/null 2>&1') != 0)
		return false;
	return system('i=0; while [ "$i" -lt 8 ]; do /etc/init.d/tailscale running >/dev/null 2>&1 && [ -S /var/run/tailscale/tailscaled.sock ] && exit 0; i=$((i+1)); sleep 1; done; exit 1') == 0;
}

function set_enabled(on) {
	if (installed()) {
		if (on) {
			ensure_started();
		} else {
			if (running())
				system('/usr/libexec/milkflint/limit 8 tailscale down >/dev/null 2>&1');
			system('/etc/init.d/tailscale stop >/dev/null 2>&1');
			system('/etc/init.d/tailscale disable >/dev/null 2>&1');
			// procd can return before the process has exited.
			if (running())
				system('i=0; while [ "$i" -lt 4 ] && /etc/init.d/tailscale running >/dev/null 2>&1; do i=$((i+1)); sleep 1; done');
		}
	}
	const out = status();
	out.failed = !out.installed || out.enabled != on || out.running != on;
	return out;
}

function login() {
	if (!installed() || !ensure_started())
		return { ...status(), failed: true };
	let out = status();
	if (out.state == 'connected' || out.state == 'approval')
		return out;
	const text = sh('tailscale up --json --accept-dns=false --accept-routes=false --ssh=false --advertise-exit-node=false --timeout=8s 2>/dev/null');
	out = status();
	if (out.state == 'login' && out.url == '')
		out.url = login_url(text);
	out.failed = out.state != 'connected' && out.state != 'approval' && out.url == '';
	return out;
}

function logout() {
	const ok = running() && system('/usr/libexec/milkflint/limit 8 tailscale logout >/dev/null 2>&1') == 0;
	return { ...status(), failed: !ok };
}

return {
	'milkflint.tailscale': {
		status: {
			call: function() {
				return status();
			},
		},
		set_enabled: {
			args: { enabled: false },
			call: function(req) {
				if (type(req.args?.enabled) != 'bool')
					return { ...status(), error: 'enabled must be a boolean' };
				return set_enabled(req.args.enabled);
			},
		},
		login: {
			call: function() {
				return login();
			},
		},
		logout: {
			call: function() {
				return logout();
			},
		},
	},
};
