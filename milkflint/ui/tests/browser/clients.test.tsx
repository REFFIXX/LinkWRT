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
  syncFirstSeen: () => Promise.resolve({ store: {}, seen: {} }),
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

// the table and the list for a phone are both there, and one is hidden
const shown = (text: string): boolean =>
  [...document.querySelectorAll('span')].some((e) => e.textContent.trim() === text && e.getClientRects().length > 0);

test('the port and the last time in the list and the sheet', async () => {
  const wired = { port: 'lan2', name: 'LAN 2', rate: 10_000_000_000 };
  devices = [
    device('02:00:00:00:00:01', 'nas', { online: true, wired }),
    device('02:00:00:00:00:02', 'tablet', { seen: new Date(2026, 11, 29, 10, 15).getTime() }),
    device('02:00:00:00:00:03', 'printer'),
  ];
  const screen = await render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );
  const title = 'The port it is in, or that the switch before it is in';
  for (const width of [1280, 375]) {
    await page.viewport(width, 900);
    await expect.poll(() => shown('Wired · LAN port 2')).toBe(true);
    expect(shown('Offline · LAN · seen Dec 29, 2026, 10:15')).toBe(true);
    expect(shown('Offline · LAN')).toBe(true);
    expect(document.querySelector(`[title="${title}"]`)?.textContent).toBe('Wired · LAN port 2');
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  }
  await screen.getByRole('button', { name: 'Edit nas' }).click();
  await expect.element(screen.getByText('10 Gbit/s on LAN port 2')).toBeVisible();
  await expect.element(screen.getByText('First seen')).toBeVisible();
  expect(screen.getByText('Last seen').query()).toBeNull();
  await screen.getByRole('button', { name: 'Cancel' }).click();
  await screen.getByRole('button', { name: 'Edit tablet' }).click();
  await expect.element(screen.getByText('Last seen')).toBeVisible();
  await expect.element(screen.getByText('Dec 29, 2026, 10:15', { exact: true })).toBeVisible();
  expect(screen.getByText('First seen').query()).toBeNull();
});

test('the connection fits with the longest VLAN label', async () => {
  const wired = { port: 'lan2.44', name: 'LAN 2', rate: 10_000_000_000 };
  devices = [device('02:00:00:00:00:04', 'tv', { online: true, network: 'W'.repeat(48), wired })];
  await render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );
  for (const width of [1280, 375]) {
    await page.viewport(width, 900);
    await expect.poll(() => shown(`Wired · ${'W'.repeat(48)} · LAN port 2`)).toBe(true);
    // the card cuts off what does not fit, so the page is never too wide
    const text = [...document.querySelectorAll('tr span, li span')].filter((e) => e.textContent.includes('WWW'));
    for (const e of text.filter((e) => e.getClientRects().length > 0))
      if (width === 375)
        expect(e.getBoundingClientRect().right).toBeLessThanOrEqual(e.closest('li')?.getBoundingClientRect().right ?? 0);
  }
});

test('in a narrow table the last time leaves room for the name', async () => {
  await page.viewport(1100, 900);
  devices = [device('02:00:00:00:00:02', 'tablet in the living room', { seen: new Date(2026, 11, 29, 10, 15).getTime() })];
  const screen = await render(
    <TooltipProvider>
      {/* as wide as beside the menu */}
      <div style={{ width: 788 }}>
        <ClientsPage />
      </div>
    </TooltipProvider>,
  );
  await expect.poll(() => shown('Offline · LAN · seen Dec 29, 2026, 10:15')).toBe(true);
  const name = screen.getByRole('table').getByText('tablet in the living room').element();
  expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
});

test('in the table the connection stays on one line', async () => {
  await page.viewport(1100, 900);
  const wifi = { band: '2.4 GHz', ssid: 'LinkWRT', signal: -55, snr: 37, connected: 1200 } as Device['wifi'];
  devices = [device('02:00:00:00:00:05', 'phone', { online: true, ip: '192.0.2.20', wifi })];
  await render(
    <TooltipProvider>
      {/* as wide as beside the menu */}
      <div style={{ width: 788 }}>
        <ClientsPage />
      </div>
    </TooltipProvider>,
  );
  const text = (): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>('table span')].find(
      (e) => e.textContent === '2.4 GHz · LinkWRT · LAN' && e.title === '',
    );
  await expect.poll(() => text()?.offsetHeight).toBeGreaterThan(0);
  expect(text()?.lastElementChild?.getClientRects()[0]?.height).toBeLessThan(30);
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
  await expect.element(page.getByText('1 new, 0 already the same, 0 differ.')).toBeVisible();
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
  await expect.element(page.getByText(/the main router gives out the addresses/)).toBeVisible();
  await expect.element(page.getByText(/outside/)).not.toBeInTheDocument();
});

test('a wired device shows the speed of its link, and one on Wi-Fi both what it uses and its link', async () => {
  const wifi = { band: '5 GHz', ssid: 'Home', signal: -50, snr: 40, rate: 1_200_000_000, connected: 60 } as Device['wifi'];
  devices = [
    device('02:00:00:00:00:01', 'nas', { online: true, ip: '192.168.1.20', wired: { port: 'lan2', rate: 2_500_000_000 } }),
    device('02:00:00:00:00:02', 'phone', { online: true, ip: '192.168.1.21', wifi, down: 8_500_000, up: 104_000 }),
    device('02:00:00:00:00:03', 'tv', { online: true, ip: '192.168.1.22' }),
  ];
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

test('sorts by its columns, filters by connection, and Clear is not there for what the filter hides', async () => {
  const wifi = (band: string, signal: number) =>
    ({ band, ssid: 'Home', signal, snr: 40, rate: 1_200_000_000, connected: 60 }) as Device['wifi'];
  devices = [
    device('02:00:00:00:00:01', 'zebra', { online: true, ip: '192.168.1.3' }),
    device('02:00:00:00:00:02', 'apple', { online: true, ip: '192.168.1.20', wifi: wifi('5 GHz', -70) }),
    device('02:00:00:00:00:03', 'mango', { online: true, ip: '192.168.1.100', wifi: wifi('2.4 GHz', -40) }),
    device('02:00:00:00:00:04', 'old-phone'),
  ];
  await page.viewport(1280, 800);
  const screen = await render(
    <TooltipProvider>
      <ClientsPage />
    </TooltipProvider>,
  );
  const online = screen.getByRole('region', { name: 'Online devices' });
  const names = (): string => [...online.element().querySelectorAll('tbody tr a')].map((a) => a.textContent).join(' ');
  await expect.element(online).toBeInTheDocument();
  expect(names()).toBe('zebra apple mango');
  await online.getByRole('button', { name: 'Name', exact: true }).click();
  expect(names()).toBe('apple mango zebra');
  await online.getByRole('button', { name: 'Name', exact: true }).click();
  expect(names()).toBe('zebra mango apple');
  await online.getByRole('button', { name: 'Signal' }).click();
  expect(names()).toBe('mango apple zebra');
  await expect.element(online.getByRole('columnheader', { name: 'Signal' })).toHaveAttribute('aria-sort', 'descending');
  await screen.getByRole('combobox', { name: 'Filter by connection' }).click();
  await page.getByRole('option', { name: '5 GHz' }).click();
  await expect.poll(names).toBe('apple');
  await expect.element(screen.getByText('· 1 of 4')).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Clear/ })).not.toBeInTheDocument();
  // a phone has no column heads: the same choices are in a menu
  await page.viewport(375, 812);
  await expect.element(screen.getByRole('combobox', { name: 'Sort by' })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
});
