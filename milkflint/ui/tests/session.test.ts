import assert from 'node:assert/strict';
import { test } from 'node:test';

const SID = 'a'.repeat(32);
const MINUTE = 60_000;

test('ten minutes without a person, and an hour where work goes on', async (t) => {
  const kept = new Map<string, string>();
  const window = Object.assign(new EventTarget(), { location: { hash: '#/dashboard' } });
  Object.assign(globalThis, {
    window,
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    },
  });
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 100 * MINUTE });
  t.mock.method(globalThis, 'fetch', (_: string, init: { body: string }) => {
    const reply = ({ id }: { id: number }): object => ({ jsonrpc: '2.0', id, result: [0, { set: true, ubus_rpc_session: SID }] });
    const body = JSON.parse(init.body) as { id: number }[] | { id: number };
    return Promise.resolve(Response.json(Array.isArray(body) ? body.map(reply) : reply(body)));
  });
  const { login } = await import('@/lib/session');
  const { getSessionId, NULL_SESSION } = await import('@/lib/ubus');
  // the button of the sign-in page is a touch too
  const touch = (): boolean => window.dispatchEvent(new Event('pointerdown'));
  const signIn = async (): Promise<void> => {
    touch();
    await login('root', 'secret');
  };

  await signIn();
  t.mock.timers.tick(9 * MINUTE);
  touch();
  t.mock.timers.tick(10 * MINUTE - 1000);
  assert.equal(getSessionId(), SID);
  t.mock.timers.tick(1000);
  assert.equal(getSessionId(), NULL_SESSION);
  assert.deepEqual([...kept], [['milkflint.signed-out', '1']]);

  // asleep no timer ran, and a touch comes first
  await signIn();
  t.mock.timers.setTime(Date.now() + 11 * MINUTE);
  touch();
  assert.equal(getSessionId(), NULL_SESSION);

  window.location.hash = '#/upgrade';
  await signIn();
  t.mock.timers.tick(59 * MINUTE);
  assert.equal(getSessionId(), SID);
  t.mock.timers.tick(MINUTE);
  assert.equal(getSessionId(), NULL_SESSION);
});
