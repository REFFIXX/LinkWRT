// The sign-in page with Cloudflare Access: in without the mask, signed out at
// Cloudflare too, and the password whenever the router does not take the pass.
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { login, logout, useSession } from '@/lib/session';
import { LoginPage } from '@/pages/login';

const SID = 'a'.repeat(32);
let answer: () => Promise<Response>;
let asked: string[];
/** What the page's own address answers: Cloudflare adds a header. */
let front: () => ResponseInit;
let order: string[];
/** Where the page went. The test stays here. */
let left: string[];
function stay(event: NavigateEvent): void {
  const { pathname } = new URL(event.destination.url);
  if (pathname === window.location.pathname) return;
  event.preventDefault();
  order.push('leave');
  left.push(pathname);
}
// each test is a visit of its own, long after the one before
let later = 0;

function json(body: unknown): () => Promise<Response> {
  return () => Promise.resolve(new Response(JSON.stringify(body)));
}

beforeEach(() => {
  sessionStorage.clear();
  asked = [];
  order = [];
  left = [];
  front = () => ({});
  window.navigation.addEventListener('navigate', stay);
  later += 60_000;
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + later);
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/cgi-bin/milkflint-cloudflared') {
      asked.push(init?.method ?? 'GET');
      return answer();
    }
    if (url === window.location.pathname) {
      order.push('HEAD');
      return new Promise((resolve) => {
        resolve(new Response(null, front()));
      });
    }
    if (url.startsWith('/ubus')) {
      if ((init?.body as string).includes('"destroy"')) order.push('destroy');
      const calls = JSON.parse(init?.body as string) as { id: number }[] | { id: number };
      const reply = ({ id }: { id: number }): unknown => ({
        jsonrpc: '2.0',
        id,
        result: [0, { set: true, ubus_rpc_session: SID }],
      });
      return Promise.resolve(new Response(JSON.stringify(Array.isArray(calls) ? calls.map(reply) : reply(calls))));
    }
    return Promise.resolve(new Response('', { status: 404 }));
  });
});

afterEach(async () => {
  await cleanup();
  // the session outlives a page here, so a test that signed in signs out
  await logout();
  window.navigation.removeEventListener('navigate', stay);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

/** The part of app.tsx that chooses between the sign-in page and the rest. `fresh`: a tab that nobody signed out in. */
function Gate({ fresh = false }: { fresh?: boolean }): ReactElement {
  const s = useSession();
  if (s.status === 'anonymous') return <LoginPage reason={fresh ? undefined : s.reason} />;
  return <p>{s.access === true ? 'in by access' : 'in by password'}</p>;
}

test('a good pass opens the page without the mask', async () => {
  let release: (r: Response) => void = () => undefined;
  answer = () => new Promise((resolve) => (release = resolve));
  const screen = await render(<Gate fresh />);
  await expect.element(screen.getByText('Signing you in with Cloudflare Access…')).toBeVisible();
  expect(screen.getByLabelText('Admin password').query()).toBeNull();
  release(new Response(JSON.stringify({ sid: SID })));
  await expect.element(screen.getByText('in by access')).toBeVisible();
});

test.each([
  ['a router without it', () => Promise.resolve(new Response('Not found', { status: 404 }))],
  ['a router that is away', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['no pass', json({ error: 'none' })],
])('with %s the page asks for the password and says nothing', async (_, reply) => {
  answer = reply;
  const screen = await render(<Gate fresh />);
  await expect.element(screen.getByLabelText('Admin password')).toBeVisible();
  expect(screen.getByText('Cloudflare', { exact: false }).query()).toBeNull();
});

test('an address that is not on the list is named, and the password still works', async () => {
  answer = json({ error: 'unlisted', email: 'partner@example.com' });
  const screen = await render(<Gate fresh />);
  await expect.element(screen.getByText('partner@example.com is not on this router’s list.', { exact: false })).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
});

test('through the tunnel, signing out ends the session at Cloudflare too', async () => {
  answer = json({ sid: SID });
  front = () => ({ headers: { 'cf-ray': '1' } });
  const screen = await render(<Gate fresh />);
  await expect.element(screen.getByText('in by access')).toBeVisible();
  await screen.rerender(<Gate />);
  await logout();
  expect(left).toEqual(['/cdn-cgi/access/logout']);
  // the router's own session went first
  expect(order).toEqual(['HEAD', 'destroy', 'leave']);
  // the page never asks with the old pass again
  await expect.element(screen.getByText('You’ve signed out.')).toBeVisible();
  expect(asked).toEqual(['POST']);
  // who comes back in this tab signed in at Cloudflare again, and goes straight in
  expect(sessionStorage.getItem('milkflint.signed-out')).toBeNull();
});

test.each([
  ['without Cloudflare in between', () => ({})],
  [
    'with no answer',
    () => {
      throw new TypeError('Failed to fetch');
    },
  ],
])('%s, signing out stays on the sign-in page and holds', async (_, reply) => {
  answer = json({ sid: SID });
  const screen = await render(<Gate fresh />);
  await expect.element(screen.getByText('in by access')).toBeVisible();
  await screen.rerender(<Gate />);
  front = reply;
  await logout();
  await expect.element(screen.getByText('You’ve signed out.')).toBeVisible();
  await expect.element(screen.getByLabelText('Admin password')).toBeVisible();
  expect(left).toEqual([]);
  expect(asked).toEqual(['POST']);
  // a reload reads this
  expect(sessionStorage.getItem('milkflint.signed-out')).toBe('1');
});

test('a session of the password leaves Cloudflare alone', async () => {
  answer = json({ error: 'none' });
  front = () => ({ headers: { 'cf-ray': '1' } });
  const screen = await render(<Gate />);
  await login('root', 'secret');
  await expect.element(screen.getByText('in by password')).toBeVisible();
  await logout();
  expect(left).toEqual([]);
  expect(order).toEqual(['destroy']);
});

test('after ten minutes without a person it signs out, and the pass does not sign in again', async () => {
  answer = json({ sid: SID });
  front = () => ({ headers: { 'cf-ray': '1' } });
  const screen = await render(<Gate fresh />);
  await expect.element(screen.getByText('in by access')).toBeVisible();
  await screen.rerender(<Gate />);
  later += 60_000;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 600_000);
  await expect.element(screen.getByText('You were signed out because nobody used this page for a while.')).toBeVisible();
  await expect.element(screen.getByLabelText('Admin password')).toBeVisible();
  expect(asked).toEqual(['POST']);
  clock.mockRestore();
});
