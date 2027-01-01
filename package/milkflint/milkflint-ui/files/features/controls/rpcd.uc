// rpcd plugin for the "controls" feature: the fan, the lights, and the switch on the side.
'use strict';

import * as controls from '/usr/libexec/milkflint/controls.uc';
import * as fan from '/usr/libexec/milkflint/fan.uc';

function status() {
	const s = controls.settings();
	const quietHours = controls.quiet_status();
	return {
		fan: fan.status(),
		lights: controls.lights() ? {
			on: controls.lights_on(), connection: controls.case_lights() ? controls.connection_on() : null,
			...(quietHours ? { quietHours } : {})
		} : null,
		switch: controls.has_switch() ? { ...s, side: controls.side(), on: s.action ? controls.is_on(s.action) : null } : null,
		choices: controls.choices()
	};
}

return {
	'milkflint.controls': {
		status: { call: status },
		lights: {
			args: { on: false },
			call: function(req) {
				if (type(req.args.on) != 'bool')
					return { error: 'input' };
				return controls.set_lights(req.args.on) ? { ok: true, ...status() } : { error: 'write' };
			}
		},
		quiet_hours: {
			args: { enabled: false, from: '', until: '', blink: false },
			call: function(req) {
				const args = req.args;
				const result = controls.set_quiet_hours(args.enabled, args.from, args.until, args.blink);
				return result.ok ? { ok: true, ...status() } : result;
			}
		},
		connection: {
			args: { on: false },
			call: function(req) {
				if (type(req.args.on) != 'bool')
					return { error: 'input' };
				if (!controls.case_lights())
					return { error: 'missing' };
				return controls.set_connection(req.args.on) ? { ok: true, ...status() } : { error: 'write' };
			}
		},
		switch: {
			args: { action: '', swap: false },
			call: function(req) {
				const action = req.args.action, swap = req.args.swap;
				if (type(swap) != 'bool' || (action != '' && !(action in controls.ACTIONS)))
					return { error: 'input' };
				if (action != '' && !controls.choices()[action])
					return { error: 'missing' };
				if (!controls.save(action, swap))
					return { error: 'write' };
				// a moment later: a change of the network can cut this answer off
				if (action != '')
					system('(sleep 1; /usr/libexec/milkflint/side-switch now) >/dev/null 2>&1 &');
				return { ok: true, ...status() };
			}
		}
	}
};
