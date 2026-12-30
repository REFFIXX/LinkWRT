// rpcd plugin for the "radar-scan" feature: start and stop a DFS radar scan
// of the 5 GHz radio's radar channels, its progress and results, and the
// chip's radar reports. The scan runs in the background
// (/usr/libexec/milkflint/radar-scan), since it takes minutes and takes the
// 5 GHz network down meanwhile (rpcd answers one call at a time); it writes
// its state to STATE.
'use strict';

import { mkdir, popen, readfile, unlink, writefile } from 'fs';
import { cursor } from 'uci';
import { scan_state, save_scan, scan_busy, nearby_busy, worker_alive } from '/usr/libexec/milkflint/radar-scan-state.uc';

const DIR = '/tmp/milkflint';
const REQUEST = DIR + '/radar-scan-request.json';
const STOP = DIR + '/radar-scan.stop';
const MIN_S = 10;
const MAX_S = 3600;
// the 5 GHz network stays down for the whole scan: at most two hours
const MAX_TOTAL_S = 7200;

function has_pid(s) {
	return type(s?.pid) == 'int' && s.pid > 0;
}

function stale_starting(s) {
	return s?.state == 'starting' && !has_pid(s) && !scan_busy(s);
}

function expire_state(s, err_msg) {
	const ended = time();
	const out = {
		...s,
		state: 'done',
		ended,
		error: err_msg,
		blocks: map(s?.blocks ?? [], (b) => (b.status == 'waiting' || b.status == 'listening') ? { ...b, status: 'failed' } : b)
	};
	mkdir(DIR);
	unlink(STOP);
	save_scan(out);
	return out;
}

// the channels with radar detection on a phy, and their DFS state
function radar_channels(phy) {
	const out = {};
	let ch = null;
	const p = popen(`iw phy ${phy} channels`);
	if (!p)
		return out;
	for (let line = p.read('line'); length(line); line = p.read('line')) {
		let m = match(line, /\* [0-9]+(\.[0-9]+)? MHz \[([0-9]+)\]/);
		if (m) {
			ch = +m[2];
			continue;
		}
		m = match(line, /DFS state: ([a-z]+)/);
		if (m && ch != null)
			out[ch] = m[1];
	}
	p.close();
	return out;
}

// the chip's radar reports, as radar-scan reads them; null when the driver doesn't keep them
function reports(phy) {
	const text = readfile(`/sys/kernel/debug/ieee80211/${phy}/mt76/rdd_reports`);
	if (text == null)
		return null;
	const out = [];
	for (let line in split(text, '\n')) {
		const w = split(trim(line), ' ');
		if (w[0] == 'report') {
			const r = { seq: +w[1], pulses: [] };
			for (let i = 2; i + 1 < length(w); i += 2)
				r[w[i]] = (w[i] == 'pri_stg') ? map(split(w[i + 1], ','), (x) => +x) : +w[i + 1];
			push(out, r);
		}
		else if (w[0] == 'pulse' && length(out))
			push(out[length(out) - 1].pulses, { kind: w[1], start: +w[3], width: +w[5], power: +w[7] });
	}
	return out;
}

const valid_phy = (p) => type(p) == 'string' && match(p, /^phy[0-9]+$/s) && readfile(`/sys/class/ieee80211/${p}/index`) != null;

return {
	'milkflint.radarscan': {
		// listen on these blocks ({ freq: control MHz, width: 20/40/80/160,
		// center: MHz }) of the 5 GHz radio, `seconds` each, its network down meanwhile
		start: {
			args: { radio: 'radio', phy: 'phy', blocks: [], seconds: 60 },
			call: function(req) {
				const a = req.args;
				if (type(a.radio) != 'string' || !match(a.radio, /^[A-Za-z0-9_]+$/s) ||
				    cursor().get('wireless', a.radio, 'band') != '5g')
					return { error: 'invalid radio' };
				if (!valid_phy(a.phy))
					return { error: 'invalid phy' };
				const seconds = a.seconds;
				if (type(seconds) != 'int' || seconds < MIN_S || seconds > MAX_S)
					return { error: 'invalid seconds' };
				if (type(a.blocks) != 'array' || !length(a.blocks) || length(a.blocks) > 8 ||
				    length(a.blocks) * seconds > MAX_TOTAL_S)
					return { error: 'invalid blocks' };
				const dfs = radar_channels(a.phy);
				const blocks = [];
				for (let b in a.blocks) {
					if (type(b) != 'object' || !(b.width in [ 20, 40, 80, 160 ]) || type(b.freq) != 'int' || type(b.center) != 'int')
						return { error: 'invalid block' };
					const n = b.width / 20;
					const centre = (b.center - 5000) / 5;
					const channels = [];
					for (let i = 0; i < n; i++)
						push(channels, centre - 2 * (n - 1) + 4 * i);
					// every channel needs radar detection, and the control channel is one of them
					if (length(filter(channels, (ch) => dfs[ch] == null)) || !(((b.freq - 5000) / 5) in channels))
						return { error: 'invalid block' };
					push(blocks, { freq: b.freq, width: b.width, center: b.center, channels });
				}
				const cur = scan_state();
				if (scan_busy(cur))
					return { error: 'busy' };
				if (stale_starting(cur))
					expire_state(cur, 'Scanner did not start.');
				// Nearby-network scan and this scan both drive the same wiphy;
				// overlapping them can leave 5 GHz stuck.
				try {
					const nearby = json(readfile('/tmp/milkflint/wifi-scan.json') ?? 'null');
					if (nearby_busy(nearby))
						return { error: 'nearby-busy' };
				}
				catch (e) {}
				const was_up = cursor().get('wireless', a.radio, 'disabled') != '1';
				const started = time();
				mkdir(DIR);
				unlink(STOP);
				const request = sprintf('%J', { radio: a.radio, phy: a.phy, seconds, blocks, was_up });
				const initial = { state: 'starting', started, radio: a.radio, phy: a.phy, seconds,
					was_up, blocks: map(blocks, (b) => ({ ...b, status: 'waiting' })) };
				if (writefile(REQUEST, request) != length(request) || !save_scan(initial))
					return { error: 'could not save radar scan request' };
				// Check that the worker was actually spawned. Leaving a pid-less
				// `starting` state made the UI poll forever and its stop request was
				// rejected by running(), which requires a live worker pid.
				const rc = system([ 'start-stop-daemon', '-S', '-b', '-x', '/usr/libexec/milkflint/radar-scan' ]);
				if (rc != 0) {
					save_scan({ ...initial, state: 'done', ended: time(), error: `could not start radar scan (status ${rc})`,
						blocks: map(blocks, (b) => ({ ...b, status: 'failed' })) });
					return { error: 'could not start radar scan' };
				}
				return { started: true, seconds: length(blocks) * seconds };
			}
		},
		// end the scan early: it stops listening within a second and brings 5 GHz back
		stop: {
			call: function() {
				const s = scan_state();
				// Clear a stale pid-less starting state immediately.
				if (stale_starting(s)) {
					expire_state(s, 'Scanner did not start.');
					return { stopping: true };
				}
				// During the short window between spawning the worker and its first
				// state write, still let Stop create the request marker. The worker
				// checks stop_asked() on start, so create it now to avoid missing early stops.
				if (s?.state == 'starting' && !has_pid(s)) {
					mkdir(DIR);
					return { stopping: writefile(STOP, '1') == 1, pending: true };
				}
				if (!scan_busy(s))
					return { stopping: false };
				mkdir(DIR);
				return { stopping: writefile(STOP, '1') == 1 };
			}
		},
		// the last scan (state none, starting, running or done), whether its process is alive, and the router's clock
		status: {
			call: function() {
				let s = scan_state() ?? { state: 'none' };
				if (stale_starting(s)) {
					s = expire_state(s, 'Scanner did not start.');
				}
				else if ((s.state == 'starting' || s.state == 'running') && !scan_busy(s)) {
					// Keep the last snapshot for a late watchdog. Only change the reply.
					s = { ...s, state: 'done', ended: s.ended ?? time(), restored: false,
						error: s.error ?? 'The scanner stopped unexpectedly.' };
					for (let b in s.blocks ?? []) {
						if (b.status == 'waiting')
							b.status = 'skipped';
						else if (b.status == 'listening')
							b.status = b.heard_after != null ? 'radar' : 'lost';
					}
				}
				s.alive = worker_alive(s.pid);
				s.now = time();
				return s;
			}
		},
		// the chip's radar reports (the last 8, from scans and normal use); reports null when the driver doesn't keep them
		reports: {
			args: { phy: 'phy' },
			call: function(req) {
				if (!valid_phy(req.args.phy))
					return { error: 'invalid phy' };
				return { reports: reports(req.args.phy), now: time() };
			}
		}
	}
};
