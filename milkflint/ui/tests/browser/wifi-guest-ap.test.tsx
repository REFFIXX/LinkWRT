import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GuestWifiPage } from '@/features/wifi-guest/page';
import type * as Uci from '@/lib/api/uci';
import type * as Mode from '@/lib/router-mode';

const router = vi.hoisted(() => ({ mode: 'ap', wifiOnly: false }));
vi.mock('@/lib/router-mode', async (original) => ({ ...(await original<typeof Mode>()), useRouterMode: () => router.mode }));
vi.mock('@/lib/api/uci', async (original) => ({
  ...(await original<typeof Uci>()),
  getConfig: (config: string) => {
    const s = (name: string, type: string, values: object) => ({ '.name': name, '.type': type, ...values });
    const guest = s('guest_radio0', 'wifi-iface', { device: 'radio0', network: 'guest', ssid: 'Visitors', disabled: '1' });
    const configs: Record<string, object[]> = {
      wireless: [s('radio0', 'wifi-device', { band: '2g' }), ...(router.wifiOnly ? [guest] : [])],
      network: [s('lan_dev', 'device', { name: 'br-lan', type: 'bridge', ports: ['lan1'] })],
    };
    return Promise.resolve(configs[config] ?? []);
  },
}));

afterEach(async () => {
  await cleanup();
});

const addNetwork = async () => {
  const screen = await render(
    <TooltipProvider>
      <GuestWifiPage />
    </TooltipProvider>,
  );
  await screen.getByRole('button', { name: 'Add guest network' }).first().click();
  await screen.getByRole('button', { name: /More settings/ }).click();
  return screen;
};

test('on an access point the page has no address, lease or VLAN fields', async () => {
  router.mode = 'ap';
  const screen = await addNetwork();
  await expect.element(screen.getByLabelText('What it’s for')).toBeVisible();
  expect(screen.getByLabelText('Router address').elements()).toHaveLength(0);
  expect(screen.getByText('Address lease').elements()).toHaveLength(0);
  expect(screen.getByLabelText('VLAN ID').elements()).toHaveLength(0);
});

test('on a router the address fields are there', async () => {
  router.mode = 'router';
  const screen = await addNetwork();
  await expect.element(screen.getByLabelText('Router address')).toBeVisible();
});

test('on a router, a network left with only its Wi-Fi gets a free address', async () => {
  router.mode = 'router';
  router.wifiOnly = true;
  const screen = await render(
    <TooltipProvider>
      <GuestWifiPage />
    </TooltipProvider>,
  );
  await screen.getByRole('button', { name: /More settings/ }).click();
  const address = screen.getByLabelText('Router address');
  await expect.element(address).toBeEnabled();
  expect((address.element() as HTMLInputElement).value).toMatch(/^192\.168\.\d+\.1$/);
});

test('an access point warns about a network that is on and on no cable', async () => {
  router.mode = 'ap';
  router.wifiOnly = false;
  const screen = await addNetwork();
  await expect.element(screen.getByText('No cable carries this network')).toBeVisible();
});
