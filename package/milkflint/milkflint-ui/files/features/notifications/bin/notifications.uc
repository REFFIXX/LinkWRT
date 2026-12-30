// ntfy delivery for the Notifications page and the watch service.
'use strict';

import { chmod, mkdir, mkdtemp, open, readfile, rename, rmdir, unlink } from 'fs';

export const CONFIG = '/etc/milkflint/notifications.json';

// Each alert, by its option in the settings, and if it is on for a new router.
export const ALERTS = { new_device: true, internet_down: true, firmware: true, attack: true, weekly: true, interface_down: false, public_address: false };

export function defaults() {
	return { enabled: false, server: 'https://ntfy.sh', topic: '', token: '', ...ALERTS };
};

export function load() {
	let saved;
	try { saved = json(readfile(CONFIG) ?? 'null'); }
	catch (e) { saved = null; }
	return { ...defaults(), ...(type(saved) == 'object' ? saved : {}) };
};

export function valid(c) {
	if (type(c.server) != 'string' || index(c.server, chr(0)) >= 0 || match(c.server, /[[:cntrl:]]/))
		return false;
	const url = match(c.server, /^https?:\/\/[A-Za-z0-9.-]+(:[0-9]+)?(\/[A-Za-z0-9._~!$&'()*+,;=:@%\/-]*)?$/s);
	if (!url || (url[1] && !(int(substr(url[1], 1), 10) >= 1 && int(substr(url[1], 1), 10) <= 65535)))
		return false;
	return type(c.topic) == 'string' && index(c.topic, chr(0)) < 0 && !match(c.topic, /[[:cntrl:]]/) &&
		((!c.enabled && c.topic == '') || match(c.topic, /^[A-Za-z0-9_-]{1,128}$/s)) &&
		type(c.token) == 'string' && index(c.token, chr(0)) < 0 && !match(c.token, /[[:cntrl:]]/);
};

export function save(c) {
	if (!valid(c))
		return false;
	mkdir('/etc/milkflint', 0o700);
	chmod('/etc/milkflint', 0o700);
	const dir = mkdtemp('/etc/milkflint/.notifications.XXXXXX');
	if (!dir || !chmod(dir, 0o700))
		return false;
	const tmp = `${dir}/settings.json`;
	const f = open(tmp, 'w', 0o600);
	if (!f) {
		rmdir(dir);
		return false;
	}
	const text = sprintf('%J\n', c);
	const all = f.write(text) === length(text);
	const closed = f.close() == true;
	const saved = closed && all && system([ 'fsync', tmp ]) == 0 && rename(tmp, CONFIG);
	unlink(tmp);
	rmdir(dir);
	return saved;
};

function quote(s) {
	return `"${replace(replace(replace(s, /\\/g, '\\\\'), /"/g, '\\"'), /[\r\n]/g, '')}"`;
}

// curl reads the authorization header from a root-only temporary config file,
// keeping bearer tokens out of process arguments and logs.
export function publish(c, title, body) {
	if (!valid(c) || !c.server || !match(c.topic, /^[A-Za-z0-9_-]{1,128}$/s))
		return false;
	const dir = mkdtemp('/tmp/milkflint-notifications.XXXXXX');
	if (!dir || !chmod(dir, 0o700))
		return false;
	const config = `${dir}/request.curl`;
	const data = `${dir}/request.body`;
	const server = replace(c.server, /\/+$/, '');
	const targetUrl = server + '/' + c.topic;
	const lines = [
		'url = ' + quote(targetUrl),
		'request = "POST"',
		'header = ' + quote('Title: ' + title)
	];
	if (c.token)
		push(lines, 'header = ' + quote('Authorization: Bearer ' + c.token));
	const cf = open(config, 'w', 0o600);
	const bf = open(data, 'w', 0o600);
	if (!cf || !bf) {
		cf?.close(); bf?.close(); unlink(config); unlink(data); rmdir(dir);
		return false;
	}
	const options = join('\n', lines) + '\n';
	const configured = cf.write(options) === length(options);
	const written = bf.write(body) === length(body);
	const config_closed = cf.close();
	const body_closed = bf.close();
	if (!configured || !written || !config_closed || !body_closed) {
		unlink(config); unlink(data); rmdir(dir);
		return false;
	}
	const rc = system([ 'curl', '--silent', '--show-error', '--fail', '--connect-timeout', '4', '--max-time', '8', '--config', config, '--data-binary', `@${data}` ]);
	unlink(config); unlink(data); rmdir(dir);
	return rc == 0;
};

// event: an alert's name with hyphens, as "new-device"
export function event_enabled(c, event) {
	const option = replace(event, /-/g, '_');
	return !!c.enabled && ALERTS[option] != null && !!c[option];
};
