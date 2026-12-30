// Settings and a test delivery for the alerts to a phone (ntfy). The watch service sends them.
'use strict';

import * as notify from '/usr/libexec/milkflint/notifications.uc';

// A saved token belongs to the saved server.
function connection(c, a) {
	if (type(a.server) != 'string' || type(a.topic) != 'string')
		return { error: 'Enter the server address and topic.' };
	if (index(a.server, chr(0)) >= 0 || index(a.topic, chr(0)) >= 0 ||
	    match(a.server, /[[:cntrl:]]/) || match(a.topic, /[[:cntrl:]]/))
		return { error: 'Check the server address and topic.' };
	if (c.token && a.token_set !== true && trim(a.server) != c.server)
		return { error: 'Enter a token for the new server or remove the saved token.' };
	if (a.token_set === true) {
		if (type(a.token) != 'string' || match(a.token, /[\r\n]/))
			return { error: 'Access token contains an invalid line break.' };
		c.token = a.token;
	}
	c.server = trim(a.server); c.topic = trim(a.topic);
	return null;
}

return {
	'milkflint.notifications': {
		get: {
			call: function() {
				const c = notify.load();
				const out = { enabled: !!c.enabled, server: c.server, topic: c.topic, token_set: !!c.token };
				for (let alert in notify.ALERTS)
					out[alert] = !!c[alert];
				return out;
			}
		},
		set: {
			args: { enabled: false, server: '', topic: '', token: '', token_set: false,
				new_device: false, interface_down: false, internet_down: false, firmware: false, attack: false, weekly: false, public_address: false },
			call: function(req) {
				const a = req.args, c = notify.load();
				if (type(a.enabled) != 'bool' || type(a.server) != 'string' || type(a.topic) != 'string' ||
				    length(filter(keys(notify.ALERTS), (alert) => type(a[alert]) != 'bool')))
					return { error: 'invalid settings' };
				const err = connection(c, a);
				if (err) return err;
				c.enabled = a.enabled;
				for (let alert in notify.ALERTS)
					c[alert] = a[alert];
				if (!notify.valid(c))
					return { error: 'Check the server URL, topic and token.' };
				if (!notify.save(c))
					return { error: 'Could not save notification settings.' };
				return { saved: true, token_set: !!c.token };
			}
		},
		test: {
			args: { server: '', topic: '', token: '', token_set: false },
			call: function(req) {
				const c = notify.load();
				const a = req?.args ?? {};
				// A test without form values uses the saved connection.
				const err = connection(c, { ...a,
					server: (a.server ?? '') == '' ? c.server : a.server,
					topic: (a.topic ?? '') == '' ? c.topic : a.topic
				});
				if (err) return err;
				c.enabled = true;
				if (!notify.valid(c))
					return { error: 'Check the server address and topic.' };
				return notify.publish(c, 'LinkWRT notification test', 'Your ntfy connection is working.')
					? { sent: true } : { error: 'ntfy could not be reached. Check the URL, topic, token, and router DNS.' };
			}
		}
	}
};
