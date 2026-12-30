// What the VPN page sends to keep its profiles, against a fake /ubus.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { z } from 'zod';
import { blankForm } from '../src/features/vpn-client/model.ts';
import * as api from '../src/features/vpn-client/profiles-api.ts';

const request = z.object({
  id: z.number(),
  params: z.tuple([z.string(), z.string(), z.string(), z.record(z.string(), z.unknown())]),
});
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function replyWith(reply: unknown, save: (sent: Record<string, unknown>) => unknown = () => reply): string[] {
  const calls: string[] = [];
  globalThis.fetch = (_input, init) => {
    const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : 'null');
    const replies = (Array.isArray(body) ? body : [body]).map((item) => {
      const { id, params } = request.parse(item);
      calls.push(params[2]);
      if (reply instanceof Error) throw reply;
      return { jsonrpc: '2.0', id, result: [0, params[2] === 'set_profiles' ? save(params[3]) : reply] };
    });
    return Promise.resolve(Response.json(replies));
  };
  return calls;
}

const tunnel = { ...blankForm({ sqm: false, wanRates: undefined }), endpointHost: 'vpn.example' };
const empty = { active: null, profiles: [] };

test('Check sends only the saved id, then asks for this run until the answer arrives', async () => {
  const calls: unknown[] = [];
  globalThis.fetch = (_input, init) => {
    const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : 'null');
    const { id, params } = request.parse(Array.isArray(body) ? body[0] : body);
    calls.push(params.slice(1));
    const answer =
      calls.length === 1 ? { at: '42-1' } : calls.length === 2 ? { state: 'checking' } : { state: 'ready', device: 'wan0' };
    return Promise.resolve(Response.json([{ jsonrpc: '2.0', id, result: [0, answer] }]));
  };
  assert.deepEqual(await api.checkProfile('spare'), { state: 'ready', device: 'wan0' });
  assert.deepEqual(calls, [
    ['milkflint.vpn', 'check', { id: 'spare' }],
    ['milkflint.vpn', 'check_result', { at: '42-1' }],
    ['milkflint.vpn', 'check_result', { at: '42-1' }],
  ]);
});

test('a refused check gives the reason without polling or saving', async () => {
  const calls = replyWith({ state: 'error', reason: 'Already in use.' });
  assert.deepEqual(await api.checkProfile('duplicate'), { state: 'error', reason: 'Already in use.' });
  assert.deepEqual(calls, ['check']);
});

for (const [reason, reply] of [
  ['rpcd restarted', new Error('offline')],
  ['unreadable file', { error: 'read' }],
  ['empty reply', {}],
] as const) {
  test(`no migration when profiles can’t be read: ${reason}`, async () => {
    const calls = replyWith(reply);
    await assert.rejects(api.ensureMigrated(tunnel));
    assert.deepEqual(calls, ['profiles']);
  });
}

test('no file yet or an empty list: the single tunnel becomes the first profile', async () => {
  const calls = replyWith(empty, (sent) => sent);
  const store = await api.ensureMigrated(tunnel);
  assert.deepEqual(calls, ['profiles', 'set_profiles']);
  assert.equal(store.profiles.length, 1);
  assert.equal(store.profiles[0]?.endpointHost, tunnel.endpointHost);
});

test('a valid empty list stays empty without a tunnel', async () => {
  const calls = replyWith(empty);
  const store = await api.ensureMigrated(blankForm({ sqm: false, wanRates: undefined }));
  assert.deepEqual(store.profiles, []);
  assert.deepEqual(calls, ['profiles']);
});

test('turning off the VPN with unreadable profiles does not write them', () => {
  assert.equal(api.profileWriter(undefined, undefined, tunnel), undefined);
});

test('a failed profile save is retryable', async () => {
  const calls = replyWith({ error: 'write' });
  const write = api.profileWriter({ active: 'first', profiles: [] }, { active: undefined, profiles: [] });
  assert.ok(write);
  await assert.rejects(write(), /Couldn’t save VPN profiles/);
  assert.deepEqual(calls, ['set_profiles']);
});

test('an unchanged profile store needs no write for a kill switch change', async () => {
  const calls = replyWith(empty, (sent) => sent);
  const store = await api.ensureMigrated(tunnel);
  const changed = { ...tunnel, killSwitch: !tunnel.killSwitch };
  assert.equal(api.profileWriter(store, store, changed), undefined);
  assert.deepEqual(calls, ['profiles', 'set_profiles']);
  const write = api.profileWriter(store, store, { ...tunnel, endpointHost: 'other.example' });
  assert.ok(write);
  assert.equal((await write()).profiles[0]?.endpointHost, 'other.example');
});

test('deleting the last profile sends a text for the active one: rpcd refuses null, and the private key stayed', async () => {
  let sent: Record<string, unknown> = {};
  replyWith(empty, (params) => {
    sent = params;
    return empty;
  });
  assert.deepEqual(await api.saveProfiles({ active: undefined, profiles: [] }), { active: undefined, profiles: [] });
  assert.deepEqual(sent, { active: '', profiles: [] });
});
