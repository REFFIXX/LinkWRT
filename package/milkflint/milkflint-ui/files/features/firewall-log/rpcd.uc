// Firewall log. The package (luci-app-log-viewer) has no ubus object of its
// own: it logs through nftables and answers through helper programs. This
// wraps those helpers. The inits follow the page's switch: milkflint-firewall-log
// matches them at boot, and sync after a save.
'use strict';

import { access, chmod, open, popen, readfile, rename, unlink, mkdir, stat, writefile } from 'fs';
import { cursor } from 'uci';
import * as own from '/usr/libexec/milkflint/firewall-log.uc';
import * as geo from '/usr/libexec/milkflint/geo.uc';

// LinkUI on someone's own OpenWrt: the log program of the images is not there, so this has its own
const OWN = access('/usr/share/milkflint/addon') == true && access('/usr/sbin/infra-port-watch', 'x') != true;
const OWN_GEO = '/usr/share/milkflint/geoip/GeoLite2-Country.mmdb';

function sh(cmd) {
	const p = popen(cmd, 'r');
	if (!p)
		return '';
	const v = p.read('all') ?? '';
	p.close();
	return v;
}

function read_json(raw) {
	if (raw == '')
		return null;
	try {
		return json(raw);
	}
	catch (e) {
		return null;
	}
}

function one_of(value, allowed, fallback) {
	if (type(value) != 'string')
		return fallback;
	for (let item in allowed) {
		if (item == value)
			return value;
	}
	return fallback;
}

function clip_search(value) {
	if (type(value) != 'string')
		return '';
	let out = '';
	let i = 0;
	while (i < length(value) && length(out) < 64) {
		const c = substr(value, i, 1);
		if (match(c, /^[0-9A-Za-z:._ -]$/s))
			out += c;
		i++;
	}
	return out;
}

function field(line, key) {
	let re = null;
	if (key == 'SRC')
		re = /(^|[ \t])SRC=([^ \t]+)/;
	else if (key == 'DST')
		re = /(^|[ \t])DST=([^ \t]+)/;
	else if (key == 'DPT')
		re = /(^|[ \t])DPT=([^ \t]+)/;
	else if (key == 'PROTO')
		re = /(^|[ \t])PROTO=([^ \t]+)/;
	else
		return '';
	const m = match(line, re);
	return m ? m[2] : '';
}

function verdict_of(line) {
	if (index(line, 'INFRA_PORT_OTHER:') >= 0)
		return 'other';
	if (index(line, 'INFRA_PORT_BLOCK:') >= 0)
		return 'blocked';
	if (index(line, 'INFRA_PORT_HIT:') >= 0)
		return 'probe';
	if (match(line, /(ALLOWED|ALLOW:|ACCEPTED|ACCEPT:|PASSED|PASS:)/))
		return 'allowed';
	if (match(line, /(DROP|REJECT|BLOCK)/))
		return 'blocked';
	return 'probe';
}

function row_of(line, geo) {
	const tm = match(line, /^([A-Z][a-z]{2}[ \t]+\S+[ \t]+\d+[ \t]+[0-9:]+[ \t]+\d{4})/);
	const source = field(line, 'SRC');
	const dpt = field(line, 'DPT');
	const place = geo[source];
	return {
		time: tm ? tm[1] : '',
		verdict: verdict_of(line),
		source: source,
		destination: field(line, 'DST'),
		port: match(dpt, /^[0-9]+$/s) ? +dpt : 0,
		protocol: uc(field(line, 'PROTO')),
		country: place?.country ?? '',
		country_code: place?.code ?? ''
	};
}

// The downloaded database, or until there is one, the one in the image.
function geo_env() {
	if (access('/usr/share/GeoIP/GeoLite2-Country.mmdb', 'r') == true)
		return '';
	return access('/usr/share/milkflint/geoip/GeoLite2-Country.mmdb', 'r') == true
		? 'GEOIP_DB_DIR=/usr/share/milkflint/geoip ' : '';
}

function own_geo_for(sources) {
	const db = geo.open_db(OWN_GEO);
	const map = {};
	for (let ip, _v in sources) {
		const where = geo.lookup(db, ip)?.country;
		map[ip] = { country: where?.names?.en ?? '', code: where?.iso_code ?? '' };
	}
	geo.close_db(db);
	return { map, found: db != null };
}

function geo_for(sources) {
	if (OWN)
		return own_geo_for(sources);
	let args = '';
	let n = 0;
	for (let ip, _v in sources) {
		if (n >= 40)
			break;
		if (!match(ip, /^[0-9A-Fa-f:.]+$/s) || length(ip) > 45)
			continue;
		args += ' ' + ip;
		n++;
	}
	const geo = {};
	let found = false;
	if (n == 0 || access('/usr/bin/flint4-geoip', 'x') != true)
		return { map: geo, found: found };
	for (let line in split(sh(geo_env() + '/usr/bin/flint4-geoip --batch' + args), '\n')) {
		const obj = read_json(trim(line));
		if (type(obj) != 'object' || type(obj.ip) != 'string')
			continue;
		const country = type(obj.country_name) == 'string' ? obj.country_name : '';
		const code = type(obj.country_code) == 'string' ? obj.country_code : '';
		geo[obj.ip] = { country: country, code: code };
		if (country != '' || code != '')
			found = true;
	}
	return { map: geo, found: found };
}

const KEY = '/etc/milkflint/maxmind.key';

function key_ok(value) {
	return type(value) == 'string' && length(value) > 0 && length(value) <= 80 && match(value, /^[A-Za-z0-9_]+$/s) != null;
}

function has_key() {
	return access(KEY, 'r') == true;
}

const ACCOUNT = '/etc/milkflint/maxmind.account';

function account_ok(value) {
	return type(value) == 'string' && match(value, /^[0-9]{1,12}$/s) != null;
}

function saved_account() {
	const id = trim(readfile(ACCOUNT) ?? '');
	return account_ok(id) ? id : '';
}

// Written next to it first, so a power cut leaves the old one or the new one.
function save_secret(file, text) {
	const tmp = file + '.tmp';
	const f = open(tmp, 'w', 0o600);
	if (!f)
		return false;
	const all = f.write(text + '\n') == length(text) + 1;
	if (f.close() != true || !all || !chmod(tmp, 0o600) || system([ 'fsync', tmp ]) != 0 || !rename(tmp, file)) {
		unlink(tmp);
		return false;
	}
	return true;
}

const UPDATE_STATUS = '/tmp/log-viewer/geoip-update.status';

function zones_ready() {
	return access('/usr/share/GeoIP/zones/.ready', 'r') == true;
}

return {
	'milkflint.firewalllog': {
		status: {
			call: function() {
				if (OWN) {
					const s = own.settings();
					const at = stat(OWN_GEO)?.mtime;
					return {
						installed: true, own: true, rules: s.enabled && own.active(), zone_found: own.wan_zone() != null,
						port_count: own.PORT_COUNT, geoip: at != null, geo_dbip: at != null, geo_reason: '',
						geo_stale: at != null && time() - at > 45 * 86400,
						update_state: 'idle', update_message: '', has_key: has_key(), account: saved_account(), zones: zones_ready()
					};
				}
				const installed = access('/usr/sbin/infra-port-watch', 'x') == true;
				let watch = null;
				if (installed)
					watch = read_json(trim(sh('/usr/sbin/infra-port-watch get')));
				const source = geo_env();
				let geo = null;
				if (access('/usr/bin/flint4-geoip', 'x') == true)
					geo = read_json(trim(sh(source + '/usr/bin/flint4-geoip --status')));
				const upd = read_json(trim(readfile(UPDATE_STATUS) ?? ''));
				const w = type(watch) == 'object' ? watch : {};
				const g = type(geo) == 'object' ? geo : {};
				const u = type(upd) == 'object' ? upd : {};
				let ports = 0;
				if (type(w.port_count) == 'int' || type(w.port_count) == 'double')
					ports = int(w.port_count);
				return {
					installed: installed,
					rules: w.installed == true,
					// it looks for the zone only in verdict mode, and no answer is not "no zone"
					zone_found: w.zone_found != false || w.mode == 'probe',
					port_count: ports,
					geoip: g.available == true,
					geo_dbip: g.available == true && source != '',
					geo_reason: type(g.reason) == 'string' ? g.reason : '',
					geo_stale: g.stale == true,
					update_state: type(u.state) == 'string' ? u.state : 'idle',
					update_message: type(u.message) == 'string' ? u.message : '',
					has_key: has_key(),
					account: saved_account(),
					zones: zones_ready()
				};
			}
		},
		events: {
			args: { verdict: '', protocol: '', search: '', limit: 50 },
			call: function(req) {
				if (!OWN && access('/usr/sbin/log-viewer-query', 'x') != true)
					return { total: 0, rows: [], geoip: false };
				const args = req.args ?? {};
				const verdict = one_of(args.verdict, [ 'all', 'blocked', 'allowed', 'other', 'probe' ], 'blocked');
				const protocol = one_of(args.protocol, [ 'all', 'tcp', 'udp', 'icmp' ], 'all');
				let limit = type(args.limit) == 'int' ? args.limit : 50;
				if (limit < 1 || limit > 100)
					limit = 50;
				const search = clip_search(args.search);
				let cmd = '/usr/sbin/log-viewer-query --verdict ' + verdict + ' --protocol ' + protocol + ' --limit ' + limit + ' --sort time --order desc';
				if (search != '')
					cmd += " --search '" + search + "'";
				const page = OWN ? own.query(verdict, protocol, search, limit) : read_json(trim(sh(cmd)));
				const lines = type(page) == 'object' && type(page.lines) == 'array' ? page.lines : [];
				const sources = {};
				let n = 0;
				for (let line in lines) {
					if (type(line) != 'string')
						continue;
					const ip = field(line, 'SRC');
					if (ip == '' || sources[ip] != null)
						continue;
					sources[ip] = 1;
					n++;
					if (n >= 40)
						break;
				}
				const looked = geo_for(sources);
				const rows = [];
				for (let line in lines) {
					if (type(line) != 'string')
						continue;
					push(rows, row_of(line, looked.map));
				}
				return {
					total: type(page) == 'object' && type(page.total) == 'int' ? page.total : length(rows),
					rows: rows,
					geoip: looked.found == true
				};
			}
		},
		// enabled=1 does not start the watch while its init is disabled, and
		// the history collector is what fills the ring the query reads.
		sync: {
			call: function() {
				if (OWN) {
					const error = own.apply(false);
					system('/etc/init.d/milkflint-firewall-log restart >/dev/null 2>&1');
					return { enabled: own.settings().enabled, error };
				}
				const on = cursor().get('infra-port-watch', 'main', 'enabled') == '1';
				if (on) {
					system('/etc/init.d/infra-port-watch enable >/dev/null 2>&1');
					system('/etc/init.d/infra-port-watch restart >/dev/null 2>&1');
					system('/etc/init.d/log-viewer-history enable >/dev/null 2>&1');
					system('/etc/init.d/log-viewer-history restart >/dev/null 2>&1');
				}
				else {
					system('/etc/init.d/infra-port-watch stop >/dev/null 2>&1');
					system('/etc/init.d/infra-port-watch disable >/dev/null 2>&1');
					system('/etc/init.d/log-viewer-history stop >/dev/null 2>&1');
					system('/etc/init.d/log-viewer-history disable >/dev/null 2>&1');
				}
				// starts or stops the automatic country database update
				system('/etc/init.d/milkflint-firewall-log restart >/dev/null 2>&1');
				return { enabled: on };
			}
		},
		geoip: {
			call: function() {
				let bin = '/usr/bin/flint4-geoip-update';
				if (has_key() && access('/usr/libexec/milkflint/maxmind-geo', 'x') == true)
					bin = '/usr/libexec/milkflint/maxmind-geo';
				if (access(bin, 'x') != true)
					return { started: false };
				mkdir('/tmp/log-viewer');
				// The job starts in the background. Without this the page can read the state
				// of the last download first, and then it does not look again.
				writefile(UPDATE_STATUS, '{"state":"running","message":"The download has started."}\n');
				// A job that ends without saying why must not leave the page waiting.
				system(`(${bin} </dev/null >/tmp/log-viewer/geoip-update.out 2>&1 ||
					grep -qE '"state":"(error|failed|busy)"' ${UPDATE_STATUS} ||
					printf '{"state":"failed","message":"The download stopped before it finished."}\\n' >${UPDATE_STATUS}) >/dev/null 2>&1 &`);
				return { started: true };
			}
		},
		// { key, account }: store them. MaxMind wants both for a download. Both empty
		// removes them; an empty key with an account keeps the saved key. The key is
		// never returned. A bad one leaves what is saved as it was.
		set_key: {
			args: { key: '', account: '' },
			call: function(req) {
				const raw = req.args?.key, id = req.args?.account ?? '';
				if (type(raw) != 'string')
					return { ok: false, error: 'key' };
				if (type(id) != 'string')
					return { ok: false, error: 'account' };
				const key = trim(raw), account = trim(id);
				mkdir('/etc/milkflint', 0o700);
				chmod('/etc/milkflint', 0o700);
				if (key == '' && account == '') {
					for (let file in [ KEY, ACCOUNT ])
						if (access(file))
							unlink(file);
					return { ok: true };
				}
				if (account != '' && !account_ok(account))
					return { ok: false, error: 'account' };
				if (key == '' ? !has_key() : !key_ok(key))
					return { ok: false, error: 'key' };
				if ((account != '' && !save_secret(ACCOUNT, account)) || (key != '' && !save_secret(KEY, key)))
					return { ok: false, error: 'write' };
				return { ok: true };
			}
		}
	}
};
