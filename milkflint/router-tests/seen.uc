// Who the router heard, and what All Devices gets from it.
'use strict';

import { mkdir, unlink, writefile } from 'fs';
import { connect } from 'ubus';
import { FILE, MAX, ages, due, heard, learned, load, note } from '/usr/libexec/milkflint/seen.uc';
import { save } from '/usr/libexec/milkflint/watch.uc';

let failed = false;
function check(what, ok) {
	print(ok ? 'ok' : 'not ok', ` - ${what}\n`);
	failed = failed || !ok;
}

const a = '02:00:00:00:00:aa', b = '02:00:00:00:00:bb', c = '02:00:00:00:00:cc';
const table = hexdec('0200000000aa01000000000000000000' +
	'0200000000ff02010000000000000000' + '0200000000bb03000000000001000000');
const links = learned(table + 'x');
check('the two devices and their ports, not the router', length(links) == 2 &&
	links[0].mac == a && links[0].port == 1 && links[1].mac == b && links[1].port == 259);
const macs = heard([ table, table ], [ { clients: { [uc(a)]: { signal: -50 }, [uc(c)]: {} } } ]);
check('each once, also a station without a signal', length(macs) == 3 &&
	index(macs, a) >= 0 && index(macs, b) >= 0 && index(macs, c) >= 0);
check('at first and every minute', due(null, 0) && !due(0, 59) && due(0, 60));

const path = '/tmp/seen-test.json';
unlink(path);
const first = load(path, 100);
check('without a file', length(first.devices) == 0 && length(ages(path, 100)) == 0);
note(first, [ uc(a), 'not a MAC', b ], 100);
check('only addresses, in lower case', first.at == 100 && length(first.devices) == 2 && first.devices[a] == 100);
save(path, first);
const again = load(path, 700);
note(again, [ b, c ], 700);
save(path, again);
const ago = ages(path, 710);
check('after a restart of the service', ago[a] == 610 && ago[b] == 10 && ago[c] == 10);
check('a look too long ago', length(ages(path, 1301)) == 0);
check('after a restart of the router', length(ages(path, 699)) == 0);
writefile(path, '{');
check('a broken file', length(ages(path, 710)) == 0);
save(path, { at: 700, devices: { [a]: 701 } });
check('a time later than the look', length(ages(path, 710)) == 0);
unlink(path);

const many = load(path, 1);
note(many, [ a ], 1);
const more = [];
for (let i = 0; i < 512; i++)
	push(more, sprintf('02:00:00:01:%02x:%02x', i >> 8, i & 255));
note(many, more, 61);
check('the longest away goes', MAX == 512 && length(many.devices) == MAX && many.devices[a] == null);

if (!connect())
	system('mkdir -p /var/run/ubus /var/lock /tmp/run; ubusd & sleep 1; rpcd >/tmp/rpcd.log 2>&1 & sleep 4');
const bus = connect();
const sync = () => bus.call('milkflint.devices', 'sync', { seen: [] });
mkdir('/tmp/milkflint');
unlink(FILE);
const empty = sync();
check('sync without a file', type(empty?.seen) == 'object' && !length(empty.seen));
writefile(FILE, '{');
const broken = sync();
check('sync with a broken file', type(broken?.seen) == 'object' && !length(broken.seen));
const up = clock(true)[0];
save(FILE, { at: up, devices: { [a]: up - 100 } });
const age = sync()?.seen?.[a];
check('sync gives the age in seconds, with the fraction', type(age) == 'double' && age >= 100 && age < clock(true)[0] - up + 101);
check('get has no ages', bus.call('milkflint.devices', 'get', {})?.seen == null);
unlink(FILE);
bus.disconnect();
exit(failed ? 1 : 0);
