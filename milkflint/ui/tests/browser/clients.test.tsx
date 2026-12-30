// The Devices page: online and offline apart, and Clear for the ones that are gone.
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as Api from '@/features/clients/api';
import type { Device } from '@/features/clients/api';
import { ClientsPage } from '@/features/clients/page';
import { section } from '../uci-fixture';

const forget = vi.hoisted(() => vi.fn<(macs: readonly string[]) => Promise<void>>());
const device = (mac: string, name: string, over: Partial<Device> = {}): Device =>
  ({ mac, name, hostname: name, ip: undefined, online: false, network: 'lan', reservation: undefined, ...over }) as Device;
let devices: Device[] = [];

vi.mock('@/features/clients/devices-api', () => ({
  forgetDevices: forget,
  syncFirstSeen: () => Promise.resolve({}),
}));
vi.mock('@/features/clients/api', async (importOriginal) => ({
  ...(await importOriginal<typeof Api>()),
  loadClients: () =>
    Promise.resolve({
      data: { devices, networks: ['lan'], vlanLabels: {}, routerIp: '192.168.1.1', prefix: 24, hosts: [], leases: [] },
      counters: undefined,
    }),
}));

const router = vi.hoisted(() => ({ mode: 'router' }));
vi.mock('@/lib/router-mode', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouterMode: () => router.mode,
}));

const radio = vi.hoisted(() => ({ wifi: true }));
vi.mock('@/lib/device', async (importOriginal) => ({ ...(await importOriginal<object>()), useWifi: () => radio.wifi }));

afterEach(async () => {
  await cleanup();
  forget.mockReset();
  router.mode = 'router';
});

test('offline devices have their own group, and Clear takes only the ones without a name or a reserved address', async () => {
  devices = [
    device('02:00:00:00:00:01', 'laptop', { online: true, ip: '192.168.1.20' }),
    device('02:00:00:00:00:02', 'old-phone'),
    device('02:00:00:00:00:03', 'printer', { reservation: section('host', 'h1', { mac: '02:00:00:00:00:03', name: 'printer' }) }),
  ];
  forget.mockResolvedValue();
  await page.viewport(375, 812);
  const screen = await render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );
  const online = screen.getByRole('region', { name: 'Online devices' });
  const offline = screen.getByRole('region', { name: 'Offline devices' });
  await expect.element(online.getByText('laptop').first()).toBeInTheDocument();
  await expect.element(offline.getByText('old-phone').first()).toBeInTheDocument();
  await expect.element(offline.getByText('printer').first()).toBeInTheDocument();
  expect(online.getByText('old-phone').query()).toBeNull();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  await offline.getByRole('button', { name: 'Clear 1 device' }).click();
  expect(forget).toHaveBeenCalledWith(['02:00:00:00:00:02']);
});

test('a clear that the router refuses says so', async () => {
  devices = [device('02:00:00:00:00:02', 'old-phone')];
  forget.mockRejectedValue(new Error('The router could not clear the offline devices.'));
  const screen = await render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );
  await screen.getByRole('button', { name: 'Clear 1 device' }).click();
  await expect.element(screen.getByText('The router could not clear the offline devices.')).toBeVisible();
});

test('a router without Wi-Fi does not speak of it', async () => {
  radio.wifi = false;
  try {
    devices = [device('02:00:00:00:00:01', 'laptop', { online: true, ip: '192.168.1.20' })];
    const screen = await render(
      <TooltipProvider>
        <ClientsPage />
      </TooltipProvider>,
    );
    await expect.element(screen.getByText('laptop').first()).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Wi-Fi');
  } finally {
    radio.wifi = true;
  }
});

const LEASES = "config host\n\toption name 'tv'\n\toption mac '02:00:00:00:00:09'\n\toption ip '192.168.8.20'\n";
const chooseFile = async (): Promise<void> => {
  await render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );
  await page.getByRole('button', { name: 'Import reservations' }).click();
  await expect.element(page.getByRole('button', { name: 'Choose file' })).toBeVisible();
  await page.getByLabelText('DHCP file').upload(new File([LEASES], 'dhcp'));
  await expect.element(page.getByText('1 new, 0 unchanged, 0 different.')).toBeVisible();
};

test('Import has a button for the file, and says which addresses are outside the network', async () => {
  devices = [device('02:00:00:00:00:01', 'phone')];
  await chooseFile();
  await expect.element(page.getByText(/1 address is outside 192\.168\.1\.1\/24/)).toBeVisible();
});

test('an access point gives out no addresses, so none is outside its network', async () => {
  router.mode = 'ap';
  devices = [device('02:00:00:00:00:01', 'phone')];
  await chooseFile();
  await expect.element(page.getByText(/The main router assigns IP addresses in access point mode/)).toBeVisible();
  await expect.element(page.getByText(/outside/)).not.toBeInTheDocument();
});

test('a wired device shows the speed of its link, and one on Wi-Fi both what it uses and its link', async () => {
  const wifi = { band: '5 GHz', ssid: 'Home', signal: -50, snr: 40, rate: 1_200_000_000, connected: 60 } as Device['wifi'];
  devices = [
    device('02:00:00:00:00:01', 'nas', { online: true, ip: '192.168.1.20', wired: { port: 'lan2', rate: 2_500_000_000 } }),
    device('02:00:00:00:00:02', 'phone', { online: true, ip: '192.168.1.21', wifi, down: 8_500_000, up: 104_000 }),
    device('02:00:00:00:00:03', 'tv', { online: true, ip: '192.168.1.22' }),
  ];
  // the table and the list for a phone are both there, and one is hidden
  const shown = (text: string): boolean =>
    [...document.querySelectorAll('span')].some((e) => e.textContent.trim() === text && e.getClientRects().length > 0);
  await page.viewport(1280, 800);
  await render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );
  await expect.poll(() => shown('Link 2.5 Gbit/s')).toBe(true);
  await expect.poll(() => shown('Link 1.2 Gbit/s')).toBe(true);
  await expect.poll(() => shown('↓ 8.5 Mbit/s · ↑ 104 kbit/s')).toBe(true);
  await page.viewport(375, 812);
  await expect.poll(() => shown('Link 2.5 Gbit/s')).toBe(true);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
});
