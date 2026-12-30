// Mesh status: wrap mesh11sd's JSON status for the LinkWRT mesh page,
// plus a safe reload after UCI changes to mesh11sd.setup.
'use strict';

import { access, readfile } from 'fs';
import { cursor } from 'uci';
import { connect } from 'ubus';
import * as mesh from '/usr/libexec/milkflint/mesh-status.uc';

function local_role(st) {
	const c = cursor();
	c.load('mesh11sd');
	const portal = c.get('mesh11sd', 'setup', 'portal_detect') ?? '1';
	const auto = c.get('mesh11sd', 'setup', 'auto_config') ?? '0';
	const code = st?.setup?.node_type
		?? st?.this_node?.portal_type
		?? st?.portal_type
		?? st?.get_portal_type
		?? st?.node_type
		?? null;
	return {
		portalDetect: portal,
		autoConfig: auto,
		portalType: (code == '' || code == 'N/A') ? null : code,
		hostname: trim(readfile('/proc/sys/kernel/hostname') ?? '') || null,
		meshId: c.get('mesh11sd', 'setup', 'auto_mesh_id') ?? null
	};
}

return {
	'milkflint.mesh': {
		status: {
			call: function() {
				const installed = access('/usr/sbin/mesh11sd', 'x') == true
					|| access('/etc/init.d/mesh11sd', 'x') == true;
				const bus = connect();
				const running = installed && mesh.running(bus);
				const st = running ? mesh.read() : null;
				const peers = mesh.peers(st, mesh.signals());
				bus?.disconnect();
				return { installed, running, local: local_role(st), peers };
			}
		},
		map: {
			call: function() {
				const bus = connect();
				const out = mesh.map_of(bus);
				bus?.disconnect();
				return out;
			}
		},
		reload: {
			call: function() {
				return { reloaded: system('/usr/libexec/milkflint/mesh-sync >/dev/null 2>&1') == 0 };
			}
		},
		sync: {
			call: function() {
				const ok = system('/usr/libexec/milkflint/mesh-sync >/dev/null 2>&1') == 0;
				const on = cursor().get('mesh11sd', 'setup', 'enabled') == '1';
				const bus = connect();
				const running = mesh.running(bus);
				bus?.disconnect();
				return { enabled: on, running, ok };
			}
		}
	}
};
