// features/sqm/bin/line-speed, run for real by dash with a pretend line: a
// speed test service that refuses (429) must not be read as a slow line.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { measureError } from '../src/features/sqm/measure.ts';

const script = readFileSync(
  fileURLToPath(new URL('../../../package/milkflint/milkflint-ui/files/features/sqm/bin/line-speed', import.meta.url)),
  'utf8',
);
const scratch = mkdtempSync(join(tmpdir(), 'line-speed-'));
after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

// curl: refuses what $REFUSE matches; else the line's counter goes up. Other traffic at home always counts.
// $LIMIT is for downloads: one serves a single one at a time, late refuses all once the speed is read.
const CURL = `#!/bin/dash
for url; do :; done
echo "$url" >> "$ROOT/asked"
case "$*" in *__up*) cat > /dev/null; url=up ;; esac
code=200
case "$url" in $REFUSE) code=429 ;; esac
case "$LIMIT $*" in
"one "*__down*) if mkdir "$ROOT/busy" 2>/dev/null; then trap 'rmdir "$ROOT/busy"' EXIT; else code=429; fi ;;
"late "*__down*)
	now=$(uptime_now | sed 's/\\..*//')
	mkdir "$ROOT/first" 2>/dev/null && echo "$now" > "$ROOT/since"
	[ $((now - $(cat "$ROOT/since" 2>/dev/null || echo "$now"))) -lt 3 ] || code=429 ;;
esac
sleep 0.2
case "$*" in *%{http_code}*) printf '%s ' $code ;; esac
[ $code = 200 ] || exit 22
echo x >> "$ROOT/moved"
`;
// a counter as cat reads it: 4 MB for each request that worked, over 50 kB each reading
const CAT = `#!/bin/dash
case "$1" in
*/statistics/*)
	echo x >> "$ROOT/read"
	echo $(($(wc -l < "$ROOT/moved") * 4000000 + $(wc -l < "$ROOT/read") * 50000)) ;;
*) exec /bin/cat "$@" ;;
esac
`;
const BIN = {
  curl: CURL,
  cat: CAT,
  tc: '#!/bin/dash\necho "qdisc cake 8001: dev eth1 root"\n',
  ping: '#!/bin/dash\necho "64 bytes: time=10.0 ms"\n',
  flock: '#!/bin/dash\nexit 0\n',
  uptime_now: '#!/usr/bin/perl\nuse Time::HiRes "time"; printf "%.2f 0\\n", time - 1.7e9;\n',
  // and what a page would read at that moment
  sqm: '#!/bin/dash\necho "$1" >> "$ROOT/sqm"\n/bin/cat "$ROOT/out/line-speed.json" >> "$ROOT/seen" 2>/dev/null\n',
};

interface Result {
  phase: string;
  down?: number;
  up?: number;
  error?: string;
}

function measure(refuse: string, limit = ''): Promise<{ result: Result; asked: string; sqm: string; seen: string }> {
  const root = mkdtempSync(join(scratch, 'router-'));
  for (const d of ['bin', 'net/eth1', 'out']) mkdirSync(join(root, d), { recursive: true });
  for (const [name, text] of Object.entries(BIN)) {
    writeFileSync(join(root, 'bin', name), text);
    chmodSync(join(root, 'bin', name), 0o755);
  }
  for (const f of ['moved', 'read', 'asked']) writeFileSync(join(root, f), '');
  writeFileSync(
    join(root, 'network.sh'),
    'network_flush_cache() { :; }\nnetwork_find_wan() { wan=wan; }\nnetwork_get_device() { dev=eth1; }\n',
  );
  const moved = script
    .replaceAll('/tmp/milkflint', join(root, 'out'))
    .replaceAll('/var/lock/', `${root}/`)
    .replaceAll('/lib/functions/network.sh', join(root, 'network.sh'))
    .replaceAll('/sys/class/net', join(root, 'net'))
    .replaceAll('/etc/init.d/sqm', join(root, 'bin/sqm'))
    .replace('read -r s _ </proc/uptime', 's=$(uptime_now); s=${s% 0}')
    .replace(/^RAMP=\d+$/m, 'RAMP=1')
    .replace(/^SECONDS_EACH=\d+$/m, 'SECONDS_EACH=2');
  return new Promise((resolve) => {
    const env = { PATH: `${join(root, 'bin')}:/usr/bin:/bin`, ROOT: root, REFUSE: refuse, LIMIT: limit, LC_ALL: 'C' };
    // dash takes $REFUSE in a case as a pattern
    execFile('dash', ['-c', moved], { env }, () => {
      resolve({
        result: JSON.parse(readFileSync(join(root, 'out/line-speed.json'), 'utf8')) as Result,
        asked: readFileSync(join(root, 'asked'), 'utf8'),
        sqm: readFileSync(join(root, 'sqm'), 'utf8'),
        seen: readFileSync(join(root, 'seen'), 'utf8'),
      });
    });
  });
}

void describe('line-speed', { concurrency: 4 }, () => {
  test('nothing refused: both speeds, with large downloads', async () => {
    const { result, asked, sqm, seen } = await measure('none');
    assert.equal(result.phase, 'done');
    assert.ok((result.down ?? 0) > 10_000 && (result.up ?? 0) > 10_000, JSON.stringify(result));
    assert.doesNotMatch(asked, /bytes=5000000&/);
    assert.equal(sqm, 'stop\nstart\n');
    // a page has to know of the run before Smart Queue is off
    assert.match(seen, /^\{"phase":"down"/);
  });

  test('large downloads refused: small ones measure the line', async () => {
    const { result, asked } = await measure('*bytes=50000000*');
    assert.equal(result.phase, 'done');
    assert.ok((result.down ?? 0) > 10_000, JSON.stringify(result));
    assert.match(asked, /bytes=5000000&/);
  });

  for (const [what, refuse] of [
    ['downloads', '*__down*'],
    ['uploads', 'up'],
  ] as const) {
    test(`all ${what} refused: it says so, and Smart Queue is on again`, async () => {
      const { result, sqm } = await measure(refuse);
      assert.equal(result.phase, 'failed', JSON.stringify(result));
      assert.equal(result.error, 'refused');
      assert.equal(sqm, 'stop\nstart\n');
    });
  }

  test('most downloads refused: the few that are left do not measure the line', async () => {
    const { result } = await measure('none', 'one');
    assert.equal(result.error, 'refused', JSON.stringify(result));
  });

  test('downloads refused after the speed is read: the result stays', async () => {
    const { result } = await measure('none', 'late');
    assert.equal(result.phase, 'done', JSON.stringify(result));
  });

  test('the page has its own words for a refusal', () => {
    assert.match(measureError('refused'), /refuses/);
  });
});
