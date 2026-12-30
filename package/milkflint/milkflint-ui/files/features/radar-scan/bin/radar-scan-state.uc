// Publish a complete snapshot before a scan reserves the radio.
'use strict';

import { readfile, rename, writefile } from 'fs';

const STATE = '/tmp/milkflint/radar-scan.json';

export function scan_state() {
	try {
		return json(readfile(STATE) ?? 'null');
	}
	catch (e) {
		return null;
	}
};

export function save_scan(state) {
	const text = sprintf('%J', state);
	return writefile(STATE + '.tmp', text) == length(text) && rename(STATE + '.tmp', STATE);
};

function has_command(pid, command, argument) {
	if (type(pid) != 'int' || pid <= 0)
		return false;
	const args = split(readfile(`/proc/${pid}/cmdline`) ?? '', '\x00');
	const at = index(args, command);
	return at >= 0 && (argument == null || args[at + 1] == argument);
};

export function worker_alive(pid) {
	return has_command(pid, '/usr/libexec/milkflint/radar-scan');
};

export function recovering(pid) {
	const watch = split(trim(readfile('/tmp/milkflint/radar-scan-watchdog') ?? ''), ' ');
	return type(pid) == 'int' && +watch[0] == pid &&
		has_command(+watch[1], '/usr/libexec/milkflint/radar-scan-watchdog', `${pid}`);
};

export function scan_busy(s) {
	if (s?.state != 'starting' && s?.state != 'running')
		return false;
	if (s.pid != null)
		return worker_alive(s.pid) || recovering(s.pid);
	if (s.state != 'starting' || type(s.started) != 'int')
		return false;
	const age = time() - s.started;
	return age >= 0 && age < 15;
};

// Allow 90 seconds to scan nearby networks, plus retries.
export function nearby_busy(s) {
	if (s?.state != 'running' || type(s.started) != 'int')
		return false;
	if (s.pid != null && !has_command(s.pid, '/usr/libexec/milkflint/wifi-scan'))
		return false;
	if (type(s.started_ms) == 'int' || type(s.started_ms) == 'double') {
		const now = clock(true);
		const elapsed = now[0] * 1000 + int(now[1] / 1000000) - s.started_ms;
		return elapsed >= 0 && elapsed < 120000;
	}
	const elapsed = time() - s.started;
	return elapsed >= 0 && elapsed < 120;
};
