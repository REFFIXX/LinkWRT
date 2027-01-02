// Tests Networks & Radios when turning off a band's own Wi-Fi while Guest,
// IoT, or Internet over Wi-Fi uses a radio: warnings must stay true (Task 2),
// and save() re-reads wireless settings before writing (Task 3).
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { WifiPage } from '@/features/wifi/page';
import type { LiveBand } from '@/features/wifi/live';
import type { Section } from '@/lib/api/uci';

const calls = vi.hoisted(() => ({
  wireless: [] as Section[],
  live: undefined as LiveBand[] | undefined,
  readError: undefined as Error | undefined,
  multiLink: false,
  applied: [] as { config: string; section: string; values?: Record<string, unknown> }[],
}));

vi.mock('@/lib/ubus', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    exec: (object: string, method: string, params: Record<string, unknown> = {}): Promise<void> => {
      if (object === 'uci' && method === 'set') {
        calls.applied.push({
          config: String(params['config']),
          section: String(params['section']),
          values: params['values'] as Record<string, unknown>,
        });
      }
      return Promise.resolve();
    },
    call: (object: string, method: string, params: Record<string, unknown> = {}): Promise<unknown> => {
      if (object === 'uci' && method === 'get') {
        if (params['config'] === 'wireless') {
          if (calls.readError !== undefined) return Promise.reject(calls.readError);
          return Promise.resolve({
            values: Object.fromEntries(calls.wireless.map((s, i) => [s['.name'], { '.anonymous': false, '.index': i, ...s }])),
          });
        }
        if (params['config'] === 'milkflint') {
          return Promise.resolve({
            values: { wifi: { '.anonymous': false, '.index': 0, '.type': 'wifi', '.name': 'wifi', country_chosen: '1' } },
          });
        }
        return Promise.resolve({ values: {} });
      }
      if (object === 'uci' && method === 'changes') return Promise.resolve({ changes: { wireless: [['set']] } });
      if (object === 'uci' && (method === 'unset' || method === 'add' || method === 'delete' || method === 'commit')) {
        return Promise.resolve({});
      }
      if (object === 'system' && method === 'info') return Promise.resolve({ root: { avail: 10_000_000, free: 10_000_000 } });
      if (object === 'milkflint.undo') {
        if (method === 'status') return Promise.resolve({ armed: false, trial: false, undone: false, left: 0 });
        if (method === 'arm') return Promise.resolve({ armed: true });
        if (method === 'confirm') return Promise.resolve({ in_time: true });
        return Promise.resolve({ ok: true });
      }
      if (object === 'luci-rpc' && method === 'getWirelessDevices') {
        return Promise.resolve({
          radio0: { up: true, iwinfo: { phy: 'phy0', htmodes: ['HE20', 'HE40'] }, interfaces: [] },
          radio1: { up: true, iwinfo: { phy: 'phy1', htmodes: ['HE20', 'HE80'] }, interfaces: [] },
        });
      }
      if (object === 'iwinfo' && method === 'freqlist') return Promise.resolve({ results: [] });
      if (object === 'iwinfo' && method === 'txpowerlist') return Promise.resolve({ results: [] });
      if (object === 'iwinfo' && method === 'countrylist')
        return Promise.resolve({ results: [{ code: 'GB', country: 'United Kingdom' }] });
      if (object === 'milkflint.wifi' && method === 'countries') return Promise.resolve({ countries: ['GB'] });
      if (object === 'milkflint.wifi' && method === 'dfs') return Promise.resolve({ mhz: [] });
      if (object === 'milkflint.wifi' && method === 'radar') return Promise.resolve({ events: [], channels: [] });
      if (object === 'milkflint.wifi' && method === 'regulatory') return Promise.resolve({ dfs_region: '', rules: [] });
      if (object === 'milkflint.system' && method === 'device') return Promise.resolve({});
      return Promise.resolve({});
    },
  };
});

vi.mock('@/features/wifi/live', () => ({
  useWifiLive: () => calls.live,
}));

vi.mock('@/features/wifi/radar', () => ({
  RadarCard: () => null,
}));

vi.mock('@/lib/device', () => ({
  getDevice: () => Promise.resolve(undefined),
  useDevice: () => undefined,
  canMultiLink: () => calls.multiLink,
}));

function wrap(ui: ReactElement): ReactElement {
  return <TooltipProvider>{ui}</TooltipProvider>;
}

function baseWireless(extra: Section[] = []): Section[] {
  return [
    { '.type': 'wifi-device', '.name': 'radio0', band: '2g', channel: 'auto', htmode: 'HE20', country: 'GB' },
    { '.type': 'wifi-device', '.name': 'radio1', band: '5g', channel: '36', htmode: 'HE80', country: 'GB' },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-2g',
      encryption: 'sae-mixed',
      key: 'correct horse',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio1',
      device: 'radio1',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-5g',
      encryption: 'sae-mixed',
      key: 'correct horse',
    },
    ...extra,
  ];
}

beforeEach(() => {
  calls.live = undefined;
  calls.readError = undefined;
  calls.multiLink = false;
  calls.applied = [];
});

afterEach(async () => {
  await cleanup();
});

test('turning off every own band while Guest stays on keeps the cable warning and says other networks stay on', async () => {
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'guest_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'guest',
      ssid: 'guest-wifi',
      encryption: 'sae-mixed',
      key: 'guest password',
    },
  ]);

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  const sw5 = screen.getByRole('switch', { name: '5 GHz Wi-Fi on' });
  await expect.element(sw2).toBeVisible();
  await sw2.click();
  await sw5.click();

  await expect.element(screen.getByText(/2\.4 GHz and 5 GHz turn off/)).toBeVisible();
  const body = document.body.textContent;
  expect(body).not.toContain('Wi-Fi turns off on every band.');
  expect(body).toContain('Radios used by other Wi-Fi networks stay on.');
  expect(body).toContain('A cable still reaches the router.');

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  const dialogText = dialog.element().textContent;
  expect(dialogText).not.toContain('Every band turns off when you save.');
  expect(dialogText).toContain('Radios used by other Wi-Fi networks stay on.');
  expect(dialogText).toContain('Then only a cable reaches the router.');
});

test('turning off every own band while Internet over Wi-Fi (sta) stays on keeps the cable warning and says other networks stay on', async () => {
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'wwan_sta',
      device: 'radio0',
      mode: 'sta',
      network: 'wwan',
      ssid: 'hotel-wifi',
    },
  ]);

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  const sw5 = screen.getByRole('switch', { name: '5 GHz Wi-Fi on' });
  await expect.element(sw2).toBeVisible();
  await sw2.click();
  await sw5.click();

  await expect.element(screen.getByText(/2\.4 GHz and 5 GHz turn off/)).toBeVisible();
  const body = document.body.textContent;
  expect(body).not.toContain('Wi-Fi turns off on every band.');
  expect(body).toContain('Radios used by other Wi-Fi networks stay on.');
  expect(body).toContain('A cable still reaches the router.');

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  const dialogText = dialog.element().textContent;
  expect(dialogText).not.toContain('Every band turns off when you save.');
  expect(dialogText).toContain('Radios used by other Wi-Fi networks stay on.');
  expect(dialogText).toContain('Then only a cable reaches the router.');
});

test('turning off every own band while another AP on lan stays on drops the cable warning and says other networks stay on', async () => {
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'extra_ap_lan',
      device: 'radio0',
      mode: 'ap',
      network: 'lan',
      ssid: 'extra-home',
      encryption: 'sae-mixed',
      key: 'extra password',
    },
  ]);

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  const sw5 = screen.getByRole('switch', { name: '5 GHz Wi-Fi on' });
  await expect.element(sw2).toBeVisible();
  await sw2.click();
  await sw5.click();

  await expect.element(screen.getByText(/2\.4 GHz and 5 GHz turn off/)).toBeVisible();
  const body = document.body.textContent;
  expect(body).not.toContain('Wi-Fi turns off on every band.');
  expect(body).toContain('Radios used by other Wi-Fi networks stay on.');
  expect(body).not.toContain('A cable still reaches the router.');

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  const dialogText = dialog.element().textContent;
  expect(dialogText).not.toContain('Every band turns off when you save.');
  expect(dialogText).toContain('Radios used by other Wi-Fi networks stay on.');
  expect(dialogText).not.toContain('Then only a cable reaches the router.');
});

test('turning off every band when nothing else uses any radio still warns that only a cable reaches the router', async () => {
  calls.wireless = baseWireless();

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  const sw5 = screen.getByRole('switch', { name: '5 GHz Wi-Fi on' });
  await expect.element(sw2).toBeVisible();
  await sw2.click();
  await sw5.click();

  await expect.element(screen.getByText(/Wi-Fi turns off on every band\./)).toBeVisible();
  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  const dialogText = dialog.element().textContent;
  expect(dialogText).toContain('Every band turns off when you save.');
  expect(dialogText).toContain('Then only a cable reaches the router.');
});

test('re-reads wireless settings before save so Internet over Wi-Fi connected after load keeps its radio on', async () => {
  calls.wireless = baseWireless();

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  await expect.element(sw2).toBeVisible();
  await sw2.click();

  // Simulate Internet over Wi-Fi connecting on radio0 after the page loaded
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'wwan_sta',
      device: 'radio0',
      mode: 'sta',
      network: 'wwan',
      ssid: 'hotel-wifi',
    },
  ]);

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Turn off 2.4 GHz' }).click();

  await expect
    .poll(() => calls.applied.some((c) => c.section === 'radio0') && calls.applied.some((c) => c.section === 'default_radio0'))
    .toBe(true);
  const radio0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'radio0');
  const iface0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'default_radio0');
  expect(radio0Write?.values?.['disabled']).toBe('0');
  expect(iface0Write?.values?.['disabled']).toBe('1');
});

test('does not save and shows an error when re-reading wireless settings before save fails', async () => {
  calls.wireless = baseWireless();

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  await expect.element(sw2).toBeVisible();
  await sw2.click();

  calls.readError = new Error('wireless read failed');

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Turn off 2.4 GHz' }).click();

  await expect.element(screen.getByText(/wireless read failed/)).toBeVisible();
  expect(calls.applied).toEqual([]);
  await expect.element(sw2).not.toBeChecked();
});

test('re-reads wireless settings before save so Multi-Link turned on after load keeps its radio on', async () => {
  calls.wireless = baseWireless();

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  await expect.element(sw2).toBeVisible();
  await sw2.click();

  // Simulate Multi-Link AP turned on in another tab after the page loaded
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'milkflint_mlo',
      device: ['radio0', 'radio1'],
      mode: 'ap',
      network: 'lan',
      mlo: '1',
      ssid: 'home-mlo',
      encryption: 'sae',
      key: 'correct horse',
      disabled: '0',
    },
  ]);

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Turn off 2.4 GHz' }).click();

  await expect
    .poll(() => calls.applied.some((c) => c.section === 'radio0') && calls.applied.some((c) => c.section === 'default_radio0'))
    .toBe(true);
  const radio0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'radio0');
  const iface0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'default_radio0');
  expect(radio0Write?.values?.['disabled']).toBe('0');
  expect(iface0Write?.values?.['disabled']).toBe('1');
});

test('turning off Multi-Link on this page still wins over the re-read wireless config', async () => {
  calls.multiLink = true;
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'milkflint_mlo',
      device: ['radio0', 'radio1'],
      mode: 'ap',
      network: 'lan',
      mlo: '1',
      ssid: 'home-mlo',
      encryption: 'sae',
      key: 'correct horse',
      disabled: '0',
    },
  ]);

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  const mloSwitch = screen.getByRole('switch', { name: 'Multi-Link network on' });
  await expect.element(sw2).toBeVisible();
  await expect.element(mloSwitch).toBeVisible();
  await sw2.click();
  await mloSwitch.click();

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Turn off/ }).click();

  await expect
    .poll(
      () =>
        calls.applied.some((c) => c.section === 'radio0') &&
        calls.applied.some((c) => c.section === 'default_radio0') &&
        calls.applied.some((c) => c.section === 'milkflint_mlo'),
    )
    .toBe(true);
  const radio0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'radio0');
  const iface0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'default_radio0');
  const mloWrite = calls.applied.find((c) => c.config === 'wireless' && c.section === 'milkflint_mlo');
  expect(radio0Write?.values?.['disabled']).toBe('1');
  expect(iface0Write?.values?.['disabled']).toBe('1');
  expect(mloWrite?.values?.['disabled']).toBe('1');
});

test('editing a disabled Multi-Link network without enabling it keeps its radio on when another tab enables it before save', async () => {
  calls.multiLink = true;
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'milkflint_mlo',
      device: ['radio0', 'radio1'],
      mode: 'ap',
      network: 'lan',
      mlo: '1',
      ssid: 'home-mlo',
      encryption: 'sae',
      key: 'correct horse',
      disabled: '1',
    },
  ]);

  const screen = await render(wrap(<WifiPage />));
  const sw2 = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  const mloSwitch = screen.getByRole('switch', { name: 'Multi-Link network on' });
  await expect.element(sw2).toBeVisible();
  await expect.element(mloSwitch).toBeVisible();
  // Enable briefly to edit the network name, then turn it back off so mloEdit is set with enabled === data.mlo.enabled
  await mloSwitch.click();
  const mloSsid = screen.getByLabelText('Network name', { exact: false }).and(screen.getByRole('textbox')).last();
  await expect.element(mloSsid).toBeVisible();
  await mloSsid.fill('home-mlo-edited');
  await mloSwitch.click();
  await sw2.click();

  // Simulate another tab enabling milkflint_mlo after the page loaded
  calls.wireless = baseWireless([
    {
      '.type': 'wifi-iface',
      '.name': 'milkflint_mlo',
      device: ['radio0', 'radio1'],
      mode: 'ap',
      network: 'lan',
      mlo: '1',
      ssid: 'home-mlo',
      encryption: 'sae',
      key: 'correct horse',
      disabled: '0',
    },
  ]);

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Turn off 2.4 GHz' }).click();

  await expect
    .poll(() => calls.applied.some((c) => c.section === 'radio0') && calls.applied.some((c) => c.section === 'default_radio0'))
    .toBe(true);
  const radio0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'radio0');
  const iface0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'default_radio0');
  expect(radio0Write?.values?.['disabled']).toBe('0');
  expect(iface0Write?.values?.['disabled']).toBe('1');
});

test('own networks all off while Guest is enabled says Your Wi-Fi network is off', async () => {
  calls.wireless = [
    { '.type': 'wifi-device', '.name': 'radio0', band: '2g', channel: 'auto', htmode: 'HE20', country: 'GB' },
    { '.type': 'wifi-device', '.name': 'radio1', band: '5g', channel: '36', htmode: 'HE80', country: 'GB' },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-2g',
      encryption: 'sae-mixed',
      key: 'correct horse',
      disabled: '1',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio1',
      device: 'radio1',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-5g',
      encryption: 'sae-mixed',
      key: 'correct horse',
      disabled: '1',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'guest_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'guest',
      ssid: 'guest-wifi',
      encryption: 'sae-mixed',
      key: 'guest password',
    },
  ];

  const screen = await render(wrap(<WifiPage />));
  await expect.element(screen.getByRole('button', { name: 'Turn on Wi-Fi' })).toBeVisible();
  const title = document.querySelector('[data-slot="alert-title"]')?.textContent ?? '';
  expect(title).toBe('Your Wi-Fi network is off');
  expect(title).not.toBe('Wi-Fi is off');
});

test('own networks all off with nothing else on still says Wi-Fi is off', async () => {
  calls.wireless = [
    { '.type': 'wifi-device', '.name': 'radio0', band: '2g', channel: 'auto', htmode: 'HE20', country: 'GB', disabled: '1' },
    { '.type': 'wifi-device', '.name': 'radio1', band: '5g', channel: '36', htmode: 'HE80', country: 'GB', disabled: '1' },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-2g',
      encryption: 'sae-mixed',
      key: 'correct horse',
      disabled: '1',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio1',
      device: 'radio1',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-5g',
      encryption: 'sae-mixed',
      key: 'correct horse',
      disabled: '1',
    },
  ];

  const screen = await render(wrap(<WifiPage />));
  await expect.element(screen.getByRole('button', { name: 'Turn on Wi-Fi' })).toBeVisible();
  const title = document.querySelector('[data-slot="alert-title"]')?.textContent ?? '';
  expect(title).toBe('Wi-Fi is off');
});

test('uplink-only radio with no own network and live state off does not tell user to use the disabled switch', async () => {
  calls.wireless = [
    { '.type': 'wifi-device', '.name': 'radio0', band: '2g', channel: 'auto', htmode: 'HE20', country: 'GB' },
    {
      '.type': 'wifi-iface',
      '.name': 'wwan_sta',
      device: 'radio0',
      mode: 'sta',
      network: 'wwan',
      ssid: 'hotel-wifi',
    },
  ];
  calls.live = [
    {
      radio: 'radio0',
      band: '2g',
      state: 'off',
      ssid: undefined,
      section: undefined,
      channel: undefined,
      block: undefined,
      htmode: undefined,
      clients: 0,
      guests: undefined,
      weakest: undefined,
      down: undefined,
      up: undefined,
      sent: undefined,
      received: undefined,
      airtime: undefined,
      noise: undefined,
      txpower: undefined,
      history: [],
    },
  ];

  const screen = await render(wrap(<WifiPage />));
  const sw = screen.getByRole('switch', { name: '2.4 GHz Wi-Fi on' });
  await expect.element(sw).toBeDisabled();
  const body = document.body.textContent;
  expect(body).not.toContain('Off: turn it on with the switch.');
  expect(body).toContain('No network of its own on this band.');
});

test('turning off Multi-Link after an uplink (sta) connects keeps the shared radio on', async () => {
  calls.multiLink = true;
  // radio0 has its own network off while MLO keeps it on; radio1 has its own network on
  calls.wireless = [
    { '.type': 'wifi-device', '.name': 'radio0', band: '2g', channel: 'auto', htmode: 'HE20', country: 'GB' },
    { '.type': 'wifi-device', '.name': 'radio1', band: '5g', channel: '36', htmode: 'HE80', country: 'GB' },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-2g',
      encryption: 'sae-mixed',
      key: 'correct horse',
      disabled: '1',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio1',
      device: 'radio1',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-5g',
      encryption: 'sae-mixed',
      key: 'correct horse',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'milkflint_mlo',
      device: ['radio0', 'radio1'],
      mode: 'ap',
      network: 'lan',
      mlo: '1',
      ssid: 'home-mlo',
      encryption: 'sae',
      key: 'correct horse',
      disabled: '0',
    },
  ];

  const screen = await render(wrap(<WifiPage />));
  const mloSwitch = screen.getByRole('switch', { name: 'Multi-Link network on' });
  await expect.element(mloSwitch).toBeVisible();
  await mloSwitch.click();

  // Simulate Internet over Wi-Fi (sta) starting on radio0 after the page loaded
  calls.wireless = [
    ...calls.wireless,
    {
      '.type': 'wifi-iface',
      '.name': 'wwan_sta',
      device: 'radio0',
      mode: 'sta',
      network: 'wwan',
      ssid: 'hotel-wifi',
    },
  ];

  await screen.getByRole('button', { name: /Save/i }).click();
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Turn off/ }).click();

  await expect.poll(() => calls.applied.some((c) => c.section === 'milkflint_mlo')).toBe(true);
  const mloWrite = calls.applied.find((c) => c.config === 'wireless' && c.section === 'milkflint_mlo');
  const radio0Write = calls.applied.find((c) => c.config === 'wireless' && c.section === 'radio0');
  expect(mloWrite?.values?.['disabled']).toBe('1');
  expect(radio0Write?.values?.['disabled']).toBeUndefined();
});

test('MloCard says another network keeps the radio on for an unpicked band with another active network', async () => {
  calls.multiLink = true;
  calls.wireless = [
    { '.type': 'wifi-device', '.name': 'radio0', band: '2g', channel: 'auto', htmode: 'HE20', country: 'GB' },
    { '.type': 'wifi-device', '.name': 'radio1', band: '5g', channel: '36', htmode: 'HE80', country: 'GB' },
    { '.type': 'wifi-device', '.name': 'radio2', band: '6g', channel: '37', htmode: 'HE160', country: 'GB' },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-2g',
      encryption: 'sae-mixed',
      key: 'correct horse',
      disabled: '1',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio1',
      device: 'radio1',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-5g',
      encryption: 'sae-mixed',
      key: 'correct horse',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'default_radio2',
      device: 'radio2',
      mode: 'ap',
      network: 'lan',
      ssid: 'home-6g',
      encryption: 'sae',
      key: 'correct horse',
      disabled: '1',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'guest_radio0',
      device: 'radio0',
      mode: 'ap',
      network: 'guest',
      ssid: 'guest-wifi',
      encryption: 'sae-mixed',
      key: 'guest password',
    },
    {
      '.type': 'wifi-iface',
      '.name': 'milkflint_mlo',
      device: ['radio1', 'radio2'],
      mode: 'ap',
      network: 'lan',
      mlo: '1',
      ssid: 'home-mlo',
      encryption: 'sae',
      key: 'correct horse',
      disabled: '0',
    },
  ];

  const screen = await render(wrap(<WifiPage />));
  // Unpick 6 GHz so both 2.4 GHz (has Guest) and 6 GHz (nothing else) are unpicked with own network off
  const link6 = screen.getByRole('switch', { name: 'Link 6 GHz' });
  await expect.element(link6).toBeVisible();
  await link6.click();

  const row2 = document.getElementById('mlo-link-radio0-state')?.textContent ?? '';
  const row6 = document.getElementById('mlo-link-radio2-state')?.textContent ?? '';
  expect(row2).toContain('another network keeps the radio on');
  expect(row2).not.toContain('so is the radio');
  expect(row6).toContain('so is the radio');
});
