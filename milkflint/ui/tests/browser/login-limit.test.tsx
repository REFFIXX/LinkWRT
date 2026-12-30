// After ten wrong passwords the router's web server refuses for a minute, and the page says why.
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { LoginPage } from '@/pages/login';

afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
});

test('too many wrong passwords: wait a minute, not "restart the router"', async () => {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (!url.startsWith('/ubus')) return Promise.resolve(new Response('', { status: 404 }));
    const calls = JSON.parse(init?.body as string) as { id: number }[] | { id: number };
    const reply = ({ id }: { id: number }): unknown => ({
      jsonrpc: '2.0',
      id,
      error: { code: -32010, message: 'Too many wrong passwords' },
    });
    return Promise.resolve(new Response(JSON.stringify(Array.isArray(calls) ? calls.map(reply) : reply(calls))));
  });
  const screen = await render(<LoginPage reason={undefined} />);
  await screen.getByLabelText('Admin password').fill('wrong');
  await screen.getByRole('button', { name: 'Sign in' }).click();
  await expect.element(screen.getByText(/Too many unsuccessful sign-in attempts\. Wait a minute/)).toBeVisible();
});
