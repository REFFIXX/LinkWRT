// rpcd plugin for the "wifi-scan" feature: start a scan of nearby Wi-Fi
// networks, and read what the last one found. The scan itself runs in the
// background (/usr/libexec/milkflint/wifi-scan), since it takes seconds and
// rpcd answers one call at a time; it writes its results to STATE.
//
// Callers pass access-point ifnames (not phy names): on MT7996 multi-radio
// the bands share one phy, so a phy list would scan the wrong interfaces.
'use strict';

import { mkdir, readfile, rename, writefile } from 'fs';
import { scan_state, scan_busy, nearby_busy } from '/usr/libexec/milkflint/radar-scan-state.uc';

const STATE = '/tmp/milkflint/wifi-scan.json';

function state() {
	try {
		return json(readfile(STATE) ?? 'null');
	}
	catch (e) {
		return null;
	}
}

function save_state(s) {
	const text = sprintf('%J', s);
	return writefile(`${STATE}.tmp`, text) == length(text) && rename(`${STATE}.tmp`, STATE);
}

function now_ms() {
	const t = clock(true);
	return t[0] * 1000 + int(t[1] / 1000000);
}

function valid_iface(name) {
	return type(name) == 'string'
		&& match(name, /^[A-Za-z0-9][A-Za-z0-9._-]{0,14}$/s)
		&& readfile(`/sys/class/net/${name}/phy80211/name`) != null;
}

return {
	'milkflint.wifiscan': {
		// scan these access points, one band after another; their devices
		// hear nothing from them for the second or few each scan takes
		start: {
			args: { ifaces: [] },
			call: function(req) {
				const ifaces = req.args.ifaces;
				if (type(ifaces) != 'array' || !length(ifaces) || length(ifaces) > 8)
					return { error: 'invalid ifaces' };
				const unique = [];
				for (let name in ifaces) {
					if (!valid_iface(name))
						return { error: 'invalid iface' };
					if (index(unique, name) < 0)
						push(unique, name);
				}
				const prev = state();
				if (nearby_busy(prev))
					return { error: 'busy' };
				// Radar scan takes the 5 GHz radio down into monitor mode; do
				// not start a nearby scan on the same wiphy until it finishes.
				if (scan_busy(scan_state()))
					return { error: 'radar-busy' };
				const started = time();
				const started_ms = now_ms();
				const seq = (type(prev?.seq) == 'int' ? prev.seq : 0) + 1;
				mkdir('/tmp/milkflint');
				const pending = { state: 'running', started, started_ms, seq, ifaces: unique };
				if (!save_state(pending))
					return { error: 'could not save Wi-Fi scan request' };
				const rc = system([ 'start-stop-daemon', '-S', '-b', '-x', '/usr/libexec/milkflint/wifi-scan', '--', ...unique ]);
				if (rc != 0) {
					save_state({ ...pending, state: 'failed', finished: time(),
						error: `could not start wifi scan (status ${rc})` });
					return { error: 'could not start wifi scan' };
				}
				return { started: true };
			}
		},
		// the last scan (state none, running, done or failed) and the router's clock
		results: {
			call: function() {
				const s = state() ?? { state: 'none' };
				if (s.state == 'running' && !nearby_busy(s))
					s.state = 'failed';
				s.now = time();
				return s;
			}
		}
	}
};
