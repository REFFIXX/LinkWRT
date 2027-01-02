// A device's own page, and Smart Queue's measurement: what a press sends to the router.
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as Api from '@/features/clients/api';
import { ClientsPage } from '@/features/clients/page';
import { MeasureCard } from '@/features/sqm/measure-card';
import { announce } from '@/lib/announce';
import type * as Uci from '@/lib/api/uci';
import { UbusError, UbusStatus, UnreachableError } from '@/lib/ubus';

const mac = '02:00:00:00:00:01';
const computer = 'bc:24:11:00:00:01';
const wake = 'Wake up (Wake on LAN)';
const sent = 'Wake on LAN packet sent';
const reminder = 'Save it in Name and address, or the router can forget it.';
interface Router {
  ap: boolean;
  device: Partial<Api.Device>;
  wake: () => Promise<unknown>;
  staged: unknown[];
  calls: { object: string; method: string; params: unknown }[];
  paused: Record<string, number>;
  measured: unknown[];
}
const router = vi.hoisted((): Router => ({
  ap: false,
  device: {},
  wake: () => Promise.resolve({ ok: true, networks: ['lan'] }),
  staged: [],
  calls: [],
  paused: {},
  measured: [],
}));

vi.mock('@/lib/router-mode', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouterMode: () => (router.ap ? 'ap' : 'router'),
}));
vi.mock('@/lib/announce', () => ({ announce: vi.fn() }));
vi.mock('@/features/clients/api', async (importOriginal) => ({
  ...(await importOriginal<typeof Api>()),
  loadClients: () =>
    Promise.resolve({
      data: {
        devices: [{ mac, name: 'laptop', ip: '192.0.2.20', online: true, network: 'lan', ...router.device }],
        subnets: [],
        vlanLabels: { vlan20: 'IoT' },
        routerIp: '192.168.1.1',
        prefix: 24,
      },
      counters: undefined,
    }),
}));
vi.mock('@/lib/api/uci', async (importOriginal) => ({
  ...(await importOriginal<typeof Uci>()),
  getConfig: () => Promise.resolve([]),
  stage: (changes: unknown[]) => {
    router.staged.push(...changes);
    return Promise.resolve();
  },
  applyUnchecked: () => Promise.resolve(true),
}));
vi.mock('@/lib/ubus', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  call: (object: string, method: string, params: Record<string, unknown>) => {
    router.calls.push({ object, method, params });
    switch (`${object} ${method}`) {
      case 'milkflint.devices wake':
        return router.wake();
      case 'milkflint.devicecontrol status':
        return Promise.resolve({ now: 1000, offset: 0, paused: router.paused, extra: {} });
      case 'milkflint.devicecontrol pause':
        router.paused = { [mac]: 0 };
        return Promise.resolve({ ok: true });
      case 'milkflint.traffic usage':
        return Promise.resolve({
          columns: ['mac', 'ip', 'conns', 'rx_bytes', 'tx_bytes'],
          data: [
            [mac, '192.168.1.20', 3, 3_000_000_000, 1_000_000_000],
            ['02:00:00:00:00:09', '192.168.1.9', 3, 9e12, 0],
          ],
        });
      case 'milkflint.contentfilter querylog':
        return Promise.resolve({
          ok: true,
          items: [1, 2].map(() => ({
            time: 't',
            domain: 'ads.example',
            client_ip: 'x',
            client_name: 'x',
            reason: 'FilteredBlackList',
          })),
        });
      case 'milkflint.sqm sync':
        return Promise.resolve({ enabled: false });
      case 'milkflint.sqm measure':
        return Promise.resolve({ ok: true });
      case 'milkflint.sqm measured':
        return Promise.resolve({ result: router.measured.shift() ?? null });
      default:
        return Promise.reject(new Error(`no ${object} ${method} in this test`));
    }
  },
}));

beforeEach(() => {
  router.ap = false;
  router.device = {};
  router.wake = () => Promise.resolve({ ok: true, networks: ['lan'] });
  router.staged = [];
  router.calls = [];
  router.paused = {};
  window.location.hash = `#/clients/${mac}`;
});
afterEach(async () => {
  await cleanup();
  window.location.hash = '';
});

const draw = (): ReturnType<typeof render> =>
  render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );

test('a device has its data, blocked sites and state on one page, on a phone too', async () => {
  await page.viewport(375, 812);
  const screen = await draw();
  await expect.element(screen.getByRole('heading', { name: 'laptop', level: 1 })).toBeVisible();
  await expect.element(screen.getByText('ads.example')).toBeInTheDocument();
  await expect.element(screen.getByText('2 times')).toBeInTheDocument();
  await expect.element(screen.getByText(/^2\.8 GB down, /)).toBeInTheDocument();
  expect(router.calls.find((c) => c.method === 'querylog')?.params).toMatchObject({ mac });
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test('it fits a wide screen', async () => {
  await page.viewport(1280, 900);
  const screen = await draw();
  await expect.element(screen.getByText('ads.example')).toBeInTheDocument();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test('a speed limit is saved, and the router makes it work with the offload', async () => {
  const screen = await draw();
  await screen.getByLabelText('Download').fill('25');
  await screen.getByRole('button', { name: 'Save limit' }).click();
  await vi.waitFor(() => {
    expect(router.calls.some((c) => c.object === 'milkflint.sqm' && c.method === 'sync')).toBe(true);
  });
  expect(router.staged).toEqual([
    {
      op: 'add',
      config: 'milkflint',
      type: 'device_limit',
      name: 'limit_020000000001',
      values: { mac, down: '25000', up: '0' },
    },
  ]);
});

test('a pause goes to the router, and the page then offers Resume', async () => {
  const screen = await draw();
  await screen.getByRole('button', { name: 'Pause until I resume' }).click();
  await expect.element(screen.getByRole('button', { name: 'Resume' })).toBeVisible();
  expect(router.calls.find((c) => c.method === 'pause')?.params).toEqual({ macs: [mac], until: 0 });
});

test('a device the router does not know says so', async () => {
  window.location.hash = '#/clients/02:ff:ff:ff:ff:ff';
  const screen = await draw();
  await expect.element(screen.getByRole('heading', { name: 'Unknown device' })).toBeVisible();
});

async function drawComputer(device: Partial<Api.Device> = {}): Promise<Awaited<ReturnType<typeof draw>>> {
  router.device = { mac: computer, ...device };
  window.location.hash = `#/clients/${computer}`;
  const screen = await draw();
  await expect.element(screen.getByRole('heading', { name: 'laptop', level: 1 })).toBeVisible();
  return screen;
}

test('no wake button for a private address', async () => {
  const screen = await draw();
  await expect.element(screen.getByText('Now')).toBeVisible();
  expect(screen.getByRole('button', { name: wake }).query()).toBeNull();
});

test('no wake button on Wi-Fi', async () => {
  const screen = await drawComputer({
    wifi: {
      band: '5 GHz',
      ssid: 'Home',
      signal: -50,
      snr: 40,
      rate: 1e8,
      connected: 60,
      txBytes: 0,
      rxBytes: 0,
      node: undefined,
    },
  });
  await expect.element(screen.getByText('Now')).toBeVisible();
  expect(screen.getByRole('button', { name: wake }).query()).toBeNull();
});

test('no wake button on an access point', async () => {
  router.ap = true;
  const screen = await drawComputer();
  expect(screen.getByRole('button', { name: wake }).query()).toBeNull();
});

test('on a phone, wake a device that is offline and has only the name it sent', async () => {
  await page.viewport(375, 812);
  const screen = await drawComputer({ online: false });
  const button = screen.getByRole('button', { name: wake });
  await expect.element(button).toHaveAttribute('title', wake);
  await button.click();
  await expect.element(screen.getByText(sent)).toBeVisible();
  await expect
    .element(screen.getByText(`On LAN. It wakes a computer on a cable that has Wake on LAN turned on. ${reminder}`))
    .toBeVisible();
  expect(router.calls.filter((c) => c.method === 'wake')).toEqual([
    { object: 'milkflint.devices', method: 'wake', params: { mac: computer } },
  ]);
  await expect.element(screen.getByText('Offline', { exact: true })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  await screen.getByRole('button', { name: 'Name and address' }).click();
  await expect.element(screen.getByText(sent)).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', { name: 'Save & apply' })).toBeEnabled();
});

test('a saved name, and the networks of each press on a wide screen', async () => {
  await page.viewport(1280, 900);
  const screen = await drawComputer({ reservation: { '.name': 'host1', '.type': 'host', name: 'laptop' } });
  const button = screen.getByRole('button', { name: wake });
  router.wake = () => Promise.resolve({ ok: true, networks: ['lan', 'guest'] });
  await button.click();
  await expect
    .element(screen.getByText('On LAN and Guest. It wakes a computer on a cable that has Wake on LAN turned on.'))
    .toBeVisible();
  router.wake = () => Promise.resolve({ ok: true, networks: ['lan', 'guest', 'vlan20'] });
  await button.click();
  await expect
    .element(screen.getByText('On LAN, Guest, and IoT. It wakes a computer on a cable that has Wake on LAN turned on.'))
    .toBeVisible();
  await expect.element(screen.getByText('Online', { exact: true })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test('a reserved address is enough', async () => {
  const screen = await drawComputer({ reservation: { '.name': 'host1', '.type': 'host', ip: '192.0.2.20' } });
  await screen.getByRole('button', { name: wake }).click();
  await expect.element(screen.getByText('On LAN. It wakes a computer on a cable that has Wake on LAN turned on.')).toBeVisible();
});

test('one press at a time, and a late answer stays out of the sheet', async () => {
  const screen = await drawComputer();
  const button = screen.getByRole('button', { name: wake });
  const answer = Promise.withResolvers<unknown>();
  router.wake = () => answer.promise;
  await button.click();
  await expect.element(button).toBeDisabled();
  await screen.getByRole('button', { name: 'Name and address' }).click();
  const save = screen.getByRole('button', { name: 'Save & apply' });
  await expect.element(save).toBeEnabled();
  answer.resolve({ ok: true, networks: ['lan'] });
  await save.click();
  await expect.element(save).not.toBeInTheDocument();
  await expect.element(button).toBeEnabled();
  expect(screen.getByText(sent).query()).toBeNull();
});

test('a late answer is there when the sheet has closed without a save', async () => {
  const screen = await drawComputer();
  const answer = Promise.withResolvers<unknown>();
  router.wake = () => answer.promise;
  await screen.getByRole('button', { name: wake }).click();
  await screen.getByRole('button', { name: 'Name and address' }).click();
  await screen.getByRole('button', { name: 'Cancel' }).click();
  await expect.element(screen.getByRole('button', { name: 'Save & apply' })).not.toBeInTheDocument();
  answer.resolve({ ok: true, networks: ['lan'] });
  await expect.element(screen.getByText(sent)).toBeVisible();
});

test('a late answer does not ask to save what was saved meanwhile', async () => {
  const screen = await drawComputer();
  const answer = Promise.withResolvers<unknown>();
  router.wake = () => answer.promise;
  await screen.getByRole('button', { name: wake }).click();
  await screen.getByRole('button', { name: 'Name and address' }).click();
  router.device = { ...router.device, reservation: { '.name': 'host1', '.type': 'host', name: 'saved' } };
  const save = screen.getByRole('button', { name: 'Save & apply' });
  await save.click();
  await expect.element(save).not.toBeInTheDocument();
  await expect.element(screen.getByText('Saved and applied')).toBeVisible();
  answer.resolve({ ok: true, networks: ['lan'] });
  await expect.element(screen.getByText(sent)).toBeVisible();
  expect(document.body.textContent).not.toContain(reminder);
});

test('a screen reader hears where it went, and the reminder', async () => {
  const screen = await drawComputer();
  await screen.getByRole('button', { name: wake }).click();
  await expect.element(screen.getByText(sent)).toBeVisible();
  expect(announce).toHaveBeenLastCalledWith(expect.stringMatching(/On LAN\. .*or the router can forget it/));
});

test('each failure says what happened', async () => {
  const screen = await drawComputer();
  const button = screen.getByRole('button', { name: wake });
  for (const [error, message] of [
    ['busy', 'Wait a moment and try again.'],
    ['none', 'No home network to send it on. A zone with masquerading counts as internet.'],
    ['send', 'The router could not send the packet.'],
  ] as const) {
    router.wake = () => Promise.resolve({ ok: false, error });
    await button.click();
    await expect.element(screen.getByText('Could not send it')).toBeVisible();
    await expect.element(screen.getByText(message)).toBeVisible();
  }
  const denied = new UbusError('milkflint.devices', 'wake', UbusStatus.permissionDenied);
  router.wake = () => Promise.reject(denied);
  await button.click();
  await expect.element(screen.getByText(denied.message)).toBeVisible();
  router.wake = () => Promise.reject(new UnreachableError(new Error()));
  await button.click();
  await expect.element(screen.getByText('No answer')).toBeVisible();
  await expect.element(screen.getByText('The router did not answer. The packet may have been sent.')).toBeVisible();
});

test('a measurement suggests limits, and nothing is used before a press', async () => {
  router.measured = [
    { phase: 'done', at: 5, down: 1, up: 1 },
    { phase: 'down', at: 100 },
    { phase: 'done', at: 120, down: 100_000, up: 20_000, idle_ms: 10, down_ms: 90, up_ms: 200 },
  ];
  const use = vi.fn();
  const screen = await render(<MeasureCard disabled={false} onUse={use} />);
  await screen.getByRole('button', { name: 'Measure' }).click();
  await expect.element(screen.getByText(/190 ms longer/), { timeout: 8000 }).toBeVisible();
  expect(use).not.toHaveBeenCalled();
  await screen.getByRole('button', { name: 'Turn on with these limits' }).click();
  expect(use).toHaveBeenCalledWith('90', '18');
});
