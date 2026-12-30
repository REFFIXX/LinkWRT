// Tailscale's page: off until the switch, then a login link, then the name
// and address, then log out. The pretend router answers milkflint.tailscale.
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TailscalePage } from '@/features/tailscale/page';
import type * as Ubus from '@/lib/ubus';

interface Pretend {
  enabled: boolean;
  running: boolean;
  state: 'off' | 'starting' | 'login' | 'approval' | 'connected' | 'stopped';
  failed?: boolean;
  name: string;
  ip: string;
  url: string;
}

const tailnet = vi.hoisted((): Pretend => ({
  enabled: false,
  running: false,
  state: 'off',
  name: '',
  ip: '',
  url: '',
}));

function snapshot(): Pretend {
  return { ...tailnet };
}

vi.mock('@/lib/ubus', async (importOriginal) => {
  const real = await importOriginal<typeof Ubus>();
  return {
    ...real,
    call: (object: string, method: string, params: Record<string, unknown>, schema: { parse: (v: unknown) => unknown }) => {
      if (object !== 'milkflint.tailscale') throw new real.UbusError(object, method, real.UbusStatus.methodNotFound);
      if (method === 'set_enabled') {
        tailnet.enabled = params['enabled'] === true;
        tailnet.running = tailnet.enabled;
        tailnet.state = tailnet.enabled ? 'login' : 'off';
        tailnet.url = '';
        tailnet.name = '';
        tailnet.ip = '';
      } else if (method === 'login') {
        tailnet.enabled = true;
        tailnet.running = true;
        tailnet.state = 'login';
        return Promise.resolve(schema.parse({ installed: true, ...snapshot(), url: 'https://login.tailscale.com/a/abc' }));
      } else if (method === 'logout' && tailnet.failed !== true) {
        tailnet.enabled = true;
        tailnet.running = true;
        tailnet.state = 'login';
        tailnet.name = '';
        tailnet.ip = '';
        tailnet.url = '';
      }
      return Promise.resolve(schema.parse({ installed: true, ...snapshot() }));
    },
  };
});

beforeEach(() => {
  delete tailnet.failed;
  tailnet.enabled = false;
  tailnet.running = false;
  tailnet.state = 'off';
  tailnet.name = '';
  tailnet.ip = '';
  tailnet.url = '';
});

afterEach(async () => {
  await cleanup();
});

async function draw(): Promise<Awaited<ReturnType<typeof render>>> {
  const screen = await render(
    <TooltipProvider>
      <TailscalePage />
    </TooltipProvider>,
  );
  await expect.element(screen.getByRole('heading', { name: 'Tailscale', level: 1 })).toBeVisible();
  return screen;
}

test('turning Tailscale off clears a sign-in link returned only by the login command', async () => {
  const screen = await draw();
  await expect.element(screen.getByText('Tailscale is off. Nothing is joined.')).toBeVisible();
  const toggle = screen.getByRole('switch', { name: 'Tailscale' });
  await expect.element(toggle).not.toBeChecked();

  await toggle.click();
  await expect.element(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect.element(screen.getByText('Waiting for sign-in')).toBeVisible();

  await screen.getByRole('button', { name: 'Sign in' }).click();
  const link = screen.getByRole('link', { name: 'https://login.tailscale.com/a/abc' });
  await expect.element(link).toBeVisible();
  await expect.element(link).toHaveAttribute('href', 'https://login.tailscale.com/a/abc');
  await toggle.click();
  await expect.element(screen.getByText('Tailscale is off. Nothing is joined.')).toBeVisible();
  await expect.element(link).not.toBeInTheDocument();
  await toggle.click();
  await expect.element(screen.getByText('Select Sign in to get a sign-in link.')).toBeVisible();
  await expect.element(link).not.toBeInTheDocument();
});

test('a joined router shows its name and address, and logging out waits for a new login', async () => {
  tailnet.enabled = true;
  tailnet.running = true;
  tailnet.state = 'connected';
  tailnet.name = 'flint.tailnet.ts.net';
  tailnet.ip = '100.64.0.2';
  const screen = await draw();
  await expect.element(screen.getByText('Connected')).toBeVisible();
  await expect.element(screen.getByText('flint.tailnet.ts.net · 100.64.0.2')).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Tailscale' })).toBeChecked();

  await screen.getByRole('button', { name: 'Sign out' }).click();
  await expect.element(screen.getByRole('dialog', { name: 'Sign out of Tailscale?' })).toBeVisible();
  await screen.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect.element(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect.element(screen.getByText('Waiting for sign-in')).toBeVisible();
});

test('polling removes the sign-in link when the router joins the network', async () => {
  Object.assign(tailnet, { enabled: true, running: true, state: 'login' });
  const screen = await draw();
  await screen.getByRole('button', { name: 'Sign in' }).click();
  const link = screen.getByRole('link', { name: 'https://login.tailscale.com/a/abc' });
  await expect.element(link).toBeVisible();
  tailnet.state = 'connected';
  await expect.element(screen.getByRole('heading', { level: 2 }), { timeout: 7500 }).toHaveTextContent('Connected');
  await expect.element(link).not.toBeInTheDocument();
});

test('device approval needs an administrator and a failed logout keeps that state', async () => {
  Object.assign(tailnet, {
    enabled: true,
    running: true,
    state: 'approval',
    url: 'https://login.tailscale.com/a/abc',
    failed: true,
  });
  const screen = await draw();
  await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Waiting for approval');
  await expect.element(screen.getByText('Ask a Tailscale administrator to approve this router.')).toBeVisible();
  await expect.element(screen.getByRole('link')).not.toBeInTheDocument();
  await screen.getByRole('button', { name: 'Sign out' }).click();
  await screen.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect.element(screen.getByText('Tailscale could not sign out.')).toBeVisible();
  await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Waiting for approval');
});
