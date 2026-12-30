import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as NetDevApi from '@/features/network-devices/api';
import { NetworkDevicesPage } from '@/features/network-devices/page';
import type * as UciApi from '@/lib/api/uci';
import type { NetworkDevice, NetworkInterface } from '@/lib/api/network';
import type { Section } from '@/lib/api/uci';

const router: {
  sections: Section[];
  devices: Record<string, NetworkDevice>;
  interfaces: NetworkInterface[];
  staged: (readonly UciApi.Change[])[];
  pending?: Promise<boolean>;
  actions: { name: string; op: string }[];
} = vi.hoisted(() => ({
  sections: [],
  devices: {},
  interfaces: [],
  staged: [],
  actions: [],
}));

vi.mock('@/features/network-devices/api', async (importOriginal) => {
  const real = await importOriginal<typeof NetDevApi>();
  return {
    ...real,
    loadNetworkDevicesData: () =>
      Promise.resolve({
        sections: router.sections,
        devices: router.devices,
        interfaces: router.interfaces,
        wireless: { radio0: { up: true, interfaces: [{ ifname: 'phy0-sta0', config: { mode: 'sta' } }] } },
      }),
    runInterfaceAction: (name: string, op: NetDevApi.NetIfaceOp) => {
      router.actions.push({ name, op });
      return Promise.resolve();
    },
  };
});

vi.mock('@/lib/api/uci', async (importOriginal) => {
  const real = await importOriginal<typeof UciApi>();
  return {
    ...real,
    stage: (changes: readonly UciApi.Change[]) => {
      router.staged.push(changes);
      return Promise.resolve();
    },
    applyUnchecked: () => router.pending ?? Promise.resolve(true),
  };
});

beforeEach(() => {
  window.location.hash = '#/network-devices';
  router.sections = [
    {
      '.type': 'interface',
      '.name': 'lan',
      device: 'br-lan',
      proto: 'static',
      ipaddr: '192.168.1.1',
    },
    { '.type': 'interface', '.name': 'wan', device: 'eth1', proto: 'dhcp' },
  ];
  router.devices = {
    'br-lan': { type: 'bridge', up: true, carrier: true, macaddr: '94:83:c4:00:00:01', mtu: 1500 },
    eth1: { type: 'netdev', up: true, carrier: true, macaddr: '94:83:c4:00:00:02', mtu: 1500, speed: '10000F' },
  };
  router.interfaces = [
    { interface: 'lan', up: true, proto: 'static', device: 'br-lan', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
    { interface: 'wan', up: true, proto: 'dhcp', device: 'eth1', 'ipv4-address': [{ address: '203.0.113.10', mask: 24 }] },
  ];
  router.staged = [];
  delete router.pending;
  router.actions = [];
});

afterEach(async () => {
  await cleanup();
  window.location.hash = '';
});

test('configures device MAC override as anonymous UCI device section', async () => {
  const screen = await render(
    <TooltipProvider>
      <NetworkDevicesPage />
    </TooltipProvider>,
  );

  await expect.element(screen.getByRole('heading', { name: 'Interfaces & Devices', level: 1 })).toBeVisible();
  const panel = screen.getByRole('tabpanel', { name: 'Devices' });
  const ethRow = panel.getByRole('row').filter({ hasText: 'eth1' });
  await expect.element(ethRow).toBeVisible();
  await ethRow.getByRole('button', { name: 'Configure' }).click();

  await expect.element(screen.getByRole('heading', { name: 'Configure eth1' })).toBeVisible();
  await screen.getByLabelText('MAC address override').fill('02:11:22:33:44:55');
  await screen.getByRole('button', { name: 'Save & apply' }).click();

  await vi.waitFor(() => {
    expect(router.staged).toHaveLength(1);
  });
  expect(router.staged[0]).toEqual([
    {
      op: 'add',
      config: 'network',
      type: 'device',
      values: { name: 'eth1', macaddr: '02:11:22:33:44:55' },
    },
  ]);
});

test('triggers logical interface actions on Interfaces tab', async () => {
  window.location.hash = '#/network-devices/interfaces';
  const screen = await render(
    <TooltipProvider>
      <NetworkDevicesPage />
    </TooltipProvider>,
  );

  await expect.element(screen.getByRole('heading', { name: 'Logical interfaces' })).toBeVisible();
  const wanRow = screen.getByRole('row').filter({ hasText: 'wan' }).first();
  await wanRow.getByRole('button', { name: 'Restart' }).click();

  await vi.waitFor(() => {
    expect(router.actions).toEqual([{ name: 'wan', op: 'restart' }]);
  });
});

test('a port without a cable has no link, also when it is up', async () => {
  router.devices['phy0-sta0'] = { up: true, carrier: true };
  router.devices['wg_out'] = { up: true, carrier: true };
  router.interfaces.push({ interface: 'wg_out', proto: 'wireguard', up: true, l3_device: 'wg_out' });
  router.devices['lan2'] = { type: 'netdev', up: true, carrier: false, macaddr: '94:83:c4:00:00:03', mtu: 1500 };
  const screen = await render(
    <TooltipProvider>
      <NetworkDevicesPage />
    </TooltipProvider>,
  );

  const panel = screen.getByRole('tabpanel', { name: 'Devices' });
  await expect.element(panel.getByRole('row').filter({ hasText: 'phy0-sta0' }).getByText('Wi-Fi')).toBeVisible();
  await expect.element(panel.getByRole('row').filter({ hasText: 'wg_out' }).getByText('WireGuard')).toBeVisible();
  await expect.element(panel.getByRole('row').filter({ hasText: 'lan2' }).getByText('No link')).toBeVisible();
  await expect.element(panel.getByRole('row').filter({ hasText: 'eth1' }).getByText('10 Gbit/s')).toBeVisible();
});

test('Escape cannot close an editor while applying a device change', async () => {
  let finish: (ok: boolean) => void = () => undefined;
  router.pending = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  try {
    const screen = await render(
      <TooltipProvider>
        <NetworkDevicesPage />
      </TooltipProvider>,
    );

    await expect.element(screen.getByRole('heading', { name: 'Interfaces & Devices', level: 1 })).toBeVisible();
    const panel = screen.getByRole('tabpanel', { name: 'Devices' });
    const ethRow = panel.getByRole('row').filter({ hasText: 'eth1' });
    await expect.element(ethRow).toBeVisible();
    await ethRow.getByRole('button', { name: 'Configure' }).click();

    await expect.element(screen.getByRole('heading', { name: 'Configure eth1' })).toBeVisible();
    await screen.getByLabelText('MAC address override').fill('02:11:22:33:44:55');
    await screen.getByRole('button', { name: 'Save & apply' }).click();

    await vi.waitFor(() => {
      expect(router.staged).toHaveLength(1);
    });
    await userEvent.keyboard('{Escape}');
    await expect.element(screen.getByRole('heading', { name: 'Configure eth1' })).toBeVisible();
  } finally {
    finish(true);
  }
});

test('distinguishes Wi-Fi and switch ports from Ethernet devices', async () => {
  router.devices['office-radio'] = { type: 'Network device', devtype: 'wlan' };
  router.devices['lan2'] = { type: 'Network device', devtype: 'dsa' };
  const screen = await render(
    <TooltipProvider>
      <NetworkDevicesPage />
    </TooltipProvider>,
  );
  const panel = screen.getByRole('tabpanel', { name: 'Devices' });
  await expect
    .element(panel.getByRole('row').filter({ hasText: 'office-radio' }).getByText('Wi-Fi', { exact: true }))
    .toBeVisible();
  await expect
    .element(panel.getByRole('row').filter({ hasText: 'lan2' }).getByText('Switch port', { exact: true }))
    .toBeVisible();
  await expect.element(panel.getByRole('row').filter({ hasText: 'eth1' }).getByText('Ethernet', { exact: true })).toBeVisible();
});
