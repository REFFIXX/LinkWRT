// rpcd plugin for the automatic undo (ui/src/lib/undo.ts).
'use strict';

import { readfile, unlink } from 'fs';
import * as undo from '/usr/libexec/milkflint/undo.uc';

return {
	'milkflint.undo': {
		// what waits for a confirmation, and what was undone and nobody saw yet
		status: {
			call: function() {
				let undone = null;
				try { undone = json(readfile(undo.UNDONE) ?? 'null'); }
				catch (e) { undone = null; }
				const s = undo.load();
				return { left: s ? undo.left(s) : null, id: s?.id ?? null, trial: s?.trial === true, undone };
			}
		},
		arm: {
			args: { configs: [], seconds: 60, trial: false },
			call: function(req) {
				const configs = req.args.configs, seconds = req.args.seconds;
				if (type(configs) != 'array' || !length(configs) || length(configs) > 20 ||
				    length(filter(configs, (c) => type(c) != 'string' || !match(c, undo.NAME))))
					return { error: 'invalid configs' };
				if (type(seconds) != 'int' || seconds < 30 || seconds > 1200)
					return { error: 'invalid seconds' };
				// its copy is the only way back for the person who tries something
				if (undo.load()?.trial === true && undo.left() > 0)
					return { error: 'trial' };
				const id = undo.arm(configs, seconds, req.args.trial === true);
				if (id == null)
					return { error: 'The router could not keep a copy of the settings.' };
				if (!undo.start_timer(id)) {
					if (undo.load()?.id === id)
						undo.clear();
					return { error: 'The router could not start the undo timer.' };
				}
				return { armed: true, id };
			}
		},
		// the person doesn't want what they tried
		revert: {
			args: { id: '' },
			call: function(req) {
				return { ok: undo.hurry(req.args.id) };
			}
		},
		// keep: the person's own word. Without it, a change on trial stays on trial.
		// in_time: false if there was nothing to confirm any more
		confirm: {
			args: { id: '', keep: false },
			call: function(req) {
				const s = undo.load();
				if (!s || !s.id || req.args.id !== s.id)
					return { in_time: false };
				if (s.trial === true && req.args.keep !== true)
					return { in_time: true, trial: true };
				undo.clear();
				return { in_time: true };
			}
		},
		seen: {
			call: function() {
				unlink(undo.UNDONE);
				return { ok: true };
			}
		}
	}
};
