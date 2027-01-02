// First-seen merge and 30-day forget for milkflint.devices.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syncFirstSeen } from '../src/features/clients/devices-api.ts';
import { seenText } from '../src/features/clients/model.ts';
import { forgetStale, formatFirstSeen, mergeFirstSeen, RETAIN_SECONDS } from '../src/features/clients/first-seen.ts';

const NOW = 1_700_000_000;
const MAC_A = 'aa:bb:cc:dd:ee:01';
const MAC_B = 'aa:bb:cc:dd:ee:02';

test('the date and time the router heard it, also when it was just now', () => {
  assert.equal(seenText(undefined), undefined);
  assert.equal(seenText(new Date(2026, 11, 29, 10, 15).getTime()), 'Dec 29, 2026, 10:15');
});

test('sync has the store and the ages, also with an older router', async (t) => {
  const devices = [{ mac: MAC_A, first_seen: NOW - 1000, last_seen: NOW - 500 }];
  const store = { [MAC_A]: { firstSeen: NOW - 1000, lastSeen: NOW - 500, hidden: false } };
  let answer: { devices: typeof devices; seen?: Record<string, number> } = { devices };
  t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
    assert.ok(typeof init.body === 'string');
    const calls = JSON.parse(init.body) as { id: number }[];
    return Response.json(calls.map(({ id }) => ({ jsonrpc: '2.0', id, result: [0, answer] })));
  });
  assert.deepEqual(await syncFirstSeen([]), { store, seen: {} });
  answer = { devices, seen: { [MAC_A]: 10800, [MAC_B]: 0 } };
  assert.deepEqual(await syncFirstSeen([]), { store, seen: answer.seen });
});

test('a new MAC gets first-seen and last-seen at now', () => {
  const next = mergeFirstSeen({}, [MAC_A], NOW);
  assert.deepEqual(next[MAC_A], { firstSeen: NOW, lastSeen: NOW });
});

test('seeing a known MAC refreshes last-seen and keeps first-seen', () => {
  const store = { [MAC_A]: { firstSeen: NOW - 1000, lastSeen: NOW - 500 } };
  const next = mergeFirstSeen(store, [MAC_A], NOW);
  assert.deepEqual(next[MAC_A], { firstSeen: NOW - 1000, lastSeen: NOW });
});

test('MACs are stored lower-case', () => {
  const next = mergeFirstSeen({}, ['AA:BB:CC:DD:EE:01'], NOW);
  assert.ok(next[MAC_A] !== undefined);
  assert.equal(next['AA:BB:CC:DD:EE:01'], undefined);
});

test('invalid MACs are ignored', () => {
  const next = mergeFirstSeen({}, ['not-a-mac', MAC_A], NOW);
  assert.deepEqual(Object.keys(next), [MAC_A]);
});

test('devices silent longer than 30 days are forgotten', () => {
  const store = {
    [MAC_A]: { firstSeen: NOW - RETAIN_SECONDS - 10, lastSeen: NOW - RETAIN_SECONDS - 1 },
    [MAC_B]: { firstSeen: NOW - 100, lastSeen: NOW - 10 },
  };
  assert.deepEqual(forgetStale(store, NOW), {
    [MAC_B]: { firstSeen: NOW - 100, lastSeen: NOW - 10 },
  });
  const merged = mergeFirstSeen(store, [], NOW);
  assert.deepEqual(Object.keys(merged), [MAC_B]);
});

test('a device seen again inside the window stays', () => {
  const store = {
    [MAC_A]: { firstSeen: NOW - RETAIN_SECONDS + 60, lastSeen: NOW - RETAIN_SECONDS + 60 },
  };
  const next = mergeFirstSeen(store, [MAC_A], NOW);
  assert.deepEqual(next[MAC_A], { firstSeen: NOW - RETAIN_SECONDS + 60, lastSeen: NOW });
});

test('formatFirstSeen uses relative words inside the retain window', () => {
  assert.equal(formatFirstSeen(undefined), undefined);
  assert.equal(formatFirstSeen(NOW, NOW), 'just now');
  assert.equal(formatFirstSeen(NOW - 120, NOW), '2 min ago');
  assert.equal(formatFirstSeen(NOW - 7200, NOW), '2 h ago');
  assert.equal(formatFirstSeen(NOW - 86400, NOW), '1 day ago');
  assert.equal(formatFirstSeen(NOW - 3 * 86400, NOW), '3 days ago');
});
