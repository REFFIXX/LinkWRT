// Performance tuning for Flint 4: stock firewall flow offload, OpenWrt
// packet steering, CPU governor, TCP congestion control, and conntrack limit.
// No WED and no board hotplug.
'use strict';

import { cursor } from 'uci';
import { lsdir, mkdir, popen, readfile, writefile } from 'fs';
import * as fan from '/usr/libexec/milkflint/fan.uc';

const CT_DEFAULT_PATH = '/tmp/milkflint-conntrack-default';

function sh(cmd) {
	const p = popen(cmd, 'r');
	const v = trim(p?.read('all') ?? '');
	p?.close();
	return v;
}

function flag(expr) {
	return sh('uci -q get ' + expr) == '1';
}

function shaping_on() {
	let on = false;
	cursor().foreach('sqm', 'queue', function(s) {
		if (s.enabled == '1')
			on = true;
	});
	cursor().foreach('milkflint', 'device_limit', function(s) {
		if (+s.down > 0 || +s.up > 0)
			on = true;
	});
	return on;
}

function governors() {
	const raw = trim(readfile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_available_governors') ?? '');
	const out = [];
	for (let g in split(raw, /[ \t]+/))
		if (g != '')
			push(out, g);
	return out;
}

function governor() {
	return trim(readfile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor') ?? '');
}

function tcp_ccs() {
	const raw = trim(readfile('/proc/sys/net/ipv4/tcp_available_congestion_control') ?? '');
	const out = [];
	for (let c in split(raw, /[ \t]+/))
		if (c != '')
			push(out, c);
	return out;
}

function tcp_cc() {
	return trim(readfile('/proc/sys/net/ipv4/tcp_congestion_control') ?? '');
}

function read_int(path) {
	const v = trim(readfile(path) ?? '');
	return match(v, /^[0-9]+$/s) ? +v : 0;
}

function remember_default_ct() {
	if (readfile(CT_DEFAULT_PATH) == null && sh('uci -q get milkflint.tuning.conntrack_max') == '') {
		const cur = read_int('/proc/sys/net/netfilter/nf_conntrack_max');
		if (cur > 0)
			writefile(CT_DEFAULT_PATH, `${cur}\n`);
	}
}

function flow_active() {
	const out = sh('nft list flowtables inet fw4 2>/dev/null');
	return match(out, /flowtable[ \t]+/) != null;
}

// Commit each file only after all of its changes have succeeded.
function save_options(config, section, kind, values) {
	const c = cursor();
	if (section == null) {
		c.foreach(config, kind, (s) => { if (section == null) section = s['.name']; });
		if (section == null)
			section = c.add(config, kind);
	}
	else if (c.get(config, section) == null && !c.set(config, section, kind))
		return false;
	if (!section || c.get(config, section) != kind)
		return false;
	for (let key, value in values) {
		if (value == null) {
			if (c.get(config, section, key) != null && !c.delete(config, section, key))
				return false;
		}
		else if (!c.set(config, section, key, value))
			return false;
	}
	return c.commit(config);
}

function save_tuning(values) {
	return save_options('milkflint', 'tuning', 'tuning', values);
}


// The memory, and the part of it that zram-swap keeps compressed; in MB.
function memory() {
	const total = match(readfile('/proc/meminfo') ?? '', /MemTotal:[ \t]+([0-9]+)/);
	const zram = match(readfile('/proc/swaps') ?? '', /\/dev\/zram[0-9]+[ \t]+[a-z]+[ \t]+([0-9]+)[ \t]+([0-9]+)/);
	return {
		total: int(+(total?.[1] ?? 0) / 1024),
		zram: zram ? int(+zram[1] / 1024) : 0,
		zram_used: zram ? int(+zram[2] / 1024) : 0,
	};
}

// As OpenWrt's packet-steering.uc reads it: only '0' is off, and no choice is the same as '1'.
function steering() {
	const saved = sh('uci -q get network.@globals[0].packet_steering');
	return saved == '0' || saved == '2' ? saved : '1';
}

function status() {
	const ct_saved = sh('uci -q get milkflint.tuning.conntrack_max');
	return {
		flow: flag('firewall.@defaults[0].flow_offloading'),
		flowHw: flag('firewall.@defaults[0].flow_offloading_hw'),
		flowActive: flow_active(),
		steering: steering(),
		governor: governor(),
		governors: governors(),
		tcpCc: tcp_cc(),
		tcpCcs: tcp_ccs(),
		conntrackMax: read_int('/proc/sys/net/netfilter/nf_conntrack_max'),
		conntrackCount: read_int('/proc/sys/net/netfilter/nf_conntrack_count'),
		conntrackSetting: match(ct_saved, /^[0-9]+$/s) ? ct_saved : '',
		sqmOn: shaping_on(),
		fan: fan.status(),
		memory: memory(),
	};
}

function set_governor(name) {
	if (!match(name, /^[a-z0-9_]+$/s))
		return false;
	const allowed = governors();
	let ok = false;
	for (let g in allowed)
		if (g == name)
			ok = true;
	if (!ok)
		return false;
	let wrote = false;
	for (let cpu in lsdir('/sys/devices/system/cpu') ?? []) {
		if (!match(cpu, /^cpu[0-9]+$/s))
			continue;
		if (system(`printf '%s' '${name}' > /sys/devices/system/cpu/${cpu}/cpufreq/scaling_governor 2>/dev/null`) == 0)
			wrote = true;
	}
	if (!wrote || governor() != name)
		return false;
	return save_tuning({ governor: name });
}

function set_tcp_cc(name) {
	if (!match(name, /^[a-z0-9_]+$/s))
		return false;
	const allowed = tcp_ccs();
	let ok = false;
	for (let c in allowed)
		if (c == name)
			ok = true;
	if (!ok)
		return false;
	if (system(`printf '%s' '${name}' > /proc/sys/net/ipv4/tcp_congestion_control 2>/dev/null`) != 0)
		return false;
	if (tcp_cc() != name)
		return false;
	if (!save_tuning({ tcp_cc: name }))
		return false;
	mkdir('/etc/sysctl.d', 0o755);
	const sysctl = 'net.ipv4.tcp_congestion_control=' + name + '\n';
	return writefile('/etc/sysctl.d/99-milkflint-tuning.conf', sysctl) === length(sysctl);
}

function set_conntrack_max(raw) {
	if (type(raw) != 'string')
		return false;
	remember_default_ct();
	const v = trim(raw);
	if (v == '') {
		if (!save_tuning({ conntrack_max: null }))
			return false;
		const def_v = read_int(CT_DEFAULT_PATH);
		if (def_v > 0) {
			if (system(`printf '%s' '${def_v}' > /proc/sys/net/netfilter/nf_conntrack_max 2>/dev/null`) != 0)
				return false;
		}
		return true;
	}
	if (!match(v, /^[0-9]+$/s))
		return false;
	const n = +v;
	if (n < 16384 || n > 524288)
		return false;
	if (system(`printf '%s' '${n}' > /proc/sys/net/netfilter/nf_conntrack_max 2>/dev/null`) != 0)
		return false;
	if (read_int('/proc/sys/net/netfilter/nf_conntrack_max') != n)
		return false;
	return save_tuning({ conntrack_max: '' + n });
}

return {
	'milkflint.tuning': {
		status: {
			call: function() {
				remember_default_ct();
				return status();
			}
		},
		// The temperatures at which the fan goes to each speed. The board's own ones are not saved.
		fan: {
			args: { low: 0, medium: 0, high: 0 },
			call: function(req) {
				const temps = fan.parse(fan.own(), req.args.low, req.args.medium, req.args.high);
				if (!temps)
					return { error: 'temperatures' };
				if (!fan.set(temps))
					return { error: 'fan' };
				const setting = join(' ', temps) == join(' ', fan.own()) ? null : join(' ', temps);
				if (!save_tuning({ fan: setting }))
					return { error: 'write' };
				return { ok: true, fan: fan.status() };
			}
		},
		apply: {
			args: { flow: false, flowHw: false, steering: '', governor: '', tcpCc: '', conntrackSetting: '', setConntrack: false },
			call: function(req) {
				const warnings = [];
				const sqm = shaping_on();
				const flow = req.args.flow == true;
				let hw = (flow && req.args.flowHw == true) ? '1' : '0';
				let blocked = false;
				if (req.args.flowHw == true && sqm) {
					hw = '0';
					blocked = true;
				}
				if (!save_options('firewall', null, 'defaults', {
					flow_offloading: flow ? '1' : '0', flow_offloading_hw: hw
				}))
					return { error: 'Could not save firewall settings.' };
				// Clear stale SQM hardware-offload restore marker if user explicitly turned flow/hw off.
				if ((!flow || req.args.flowHw != true) && cursor().get('milkflint', 'sqm', 'hw_was') != null &&
				    !save_options('milkflint', 'sqm', 'sqm', { hw_was: null }))
					push(warnings, 'Could not clear the previous hardware offloading preference.');
				if (system('/etc/init.d/firewall reload >/dev/null 2>&1') != 0)
					push(warnings, 'Firewall reload returned a non-zero exit code.');
				const steer = req.args.steering;
				if (steer == '0' || steer == '1' || steer == '2') {
					if (!save_options('network', null, 'globals', { packet_steering: steer }))
						push(warnings, 'Could not save packet steering.');
					else if (system('/etc/init.d/packet_steering reload >/dev/null 2>&1') != 0)
						push(warnings, 'Could not apply packet steering.');
				}
				if (req.args.governor && !set_governor(req.args.governor))
					push(warnings, `Could not apply CPU governor "${req.args.governor}".`);
				if (req.args.tcpCc && !set_tcp_cc(req.args.tcpCc))
					push(warnings, `Could not apply TCP congestion control "${req.args.tcpCc}".`);
				if (req.args.setConntrack == true && !set_conntrack_max(req.args.conntrackSetting ?? ''))
					push(warnings, 'Could not apply connection tracking limit.');
				const out = status();
				out.blocked = blocked;
				if (length(warnings) > 0)
					out.warnings = warnings;
				return out;
			}
		}
	}
};
