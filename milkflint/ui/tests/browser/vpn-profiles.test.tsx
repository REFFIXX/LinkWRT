import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ClientPageData } from '@/features/vpn-client/api';
import { blankForm } from '@/features/vpn-client/model';
import { VpnClientPage } from '@/features/vpn-client/page';
import { profileFromForm } from '@/features/vpn-client/profiles';
import { ensureMigrated } from '@/features/vpn-client/profiles-api';
import type * as Ubus from '@/lib/ubus';
import type * as Uci from '@/lib/api/uci';
import type * as WireGuard from '@/lib/api/wireguard';

const router = vi.hoisted(() => ({
  call: vi.fn<(object: string, method: string, args: unknown) => Promise<unknown>>(),
  load: vi.fn<() => Promise<ClientPageData>>(),
  stage: vi.fn(),
}));

vi.mock('@/lib/ubus', async (importOriginal) => ({
  ...(await importOriginal<typeof Ubus>()),
  call: (object: string, method: string, args: unknown) =>
    object === 'milkflint.undo' ? Promise.resolve({ left: null, undone: null, trial: false }) : router.call(object, method, args),
}));
vi.mock('@/lib/api/uci', async (importOriginal) => ({
  ...(await importOriginal<typeof Uci>()),
  stage: router.stage,
}));
vi.mock('@/features/vpn-client/api', () => ({ loadClient: router.load }));
vi.mock('@/lib/api/wireguard', async (importOriginal) => ({
  ...(await importOriginal<typeof WireGuard>()),
  getWgStatus: () => Promise.resolve({ installed: true, now: 1, interfaces: [] }),
}));

const form = {
  ...blankForm({ wanRates: undefined, sqm: false }),
  privateKey: `${'a'.repeat(42)}A=`,
  publicKey: `${'b'.repeat(42)}E=`,
  addresses: ['10.0.0.1/32'],
  endpointHost: 'example.com',
  dns: ['10.0.0.2'],
};

function data(name: string): ClientPageData {
  return {
    form,
    profiles: { active: 'one', profiles: [profileFromForm(form, name, 'one')] },
    installed: true,
    exists: true,
    peerSection: 'wg_out_server',
    present: { network: [], firewall: [], sqm: [], milkflint: [] },
    presentDhcp: [],
    wanZone: 'wan',
    lanZone: 'lan',
    guestZones: [],
    devices: [],
    sqm: false,
    wanRates: undefined,
    lan: undefined,
    taken: [],
  };
}

afterEach(async () => {
  await cleanup();
  vi.resetAllMocks();
});

test('a failed VPN profile read never starts migration', async () => {
  router.call.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ error: 'read' });
  await expect(ensureMigrated(form)).rejects.toThrow('offline');
  await expect(ensureMigrated(form)).rejects.toThrow(/Couldn’t read/);
  expect(router.call).toHaveBeenCalledTimes(2);
  expect(router.call).not.toHaveBeenCalledWith('milkflint.vpn', 'set_profiles', expect.anything(), expect.anything());
});

test('a failed profile rename can be retried without reconfiguring the tunnel', async () => {
  router.load.mockResolvedValueOnce(data('Old server')).mockResolvedValue(data('New server'));
  router.call.mockResolvedValueOnce({ error: 'write' }).mockImplementation((_object, _method, args) => Promise.resolve(args));
  const screen = await render(
    <TooltipProvider>
      <VpnClientPage />
    </TooltipProvider>,
  );
  await screen.getByRole('button', { name: 'Old server', exact: true }).click();
  await screen.getByRole('button', { name: 'Rename', exact: true }).click();
  const dialog = screen.getByRole('dialog');
  await dialog.getByRole('textbox').fill('New server');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  const save = screen.getByRole('button', { name: 'Save & apply' });
  await save.click();
  await expect.element(screen.getByText(/Couldn’t save VPN profiles/)).toBeVisible();
  await expect.element(save).toBeEnabled();
  expect(router.stage).not.toHaveBeenCalled();
  expect(router.load).toHaveBeenCalledTimes(1);
  await screen.getByRole('button', { name: 'Dismiss' }).click();
  await save.click();
  await expect.element(save).not.toBeInTheDocument();
  await expect.element(screen.getByText('VPN profiles saved.')).toBeVisible();
  expect(router.call).toHaveBeenCalledTimes(2);
  expect(router.call.mock.calls[1]?.[2]).toMatchObject({ active: 'one', profiles: [{ name: 'New server' }] });
  expect(router.load).toHaveBeenCalledTimes(2);
  expect(router.stage).not.toHaveBeenCalled();
});
test('VLAN routing switches reflect the saved zones and keep edits local until Save', async () => {
  const state = data('Office');
  router.load.mockResolvedValue({
    ...state,
    form: { ...state.form, vlans: ['work'] },
    vlanZones: [
      { id: 'work', label: 'Office network' },
      { id: 'media', label: 'Media network' },
    ],
  });
  const screen = await render(
    <TooltipProvider>
      <VpnClientPage />
    </TooltipProvider>,
  );
  const work = screen.getByRole('switch', { name: 'Everything on Office network' });
  const media = screen.getByRole('switch', { name: 'Everything on Media network' });
  await expect.element(work).toBeChecked();
  await expect.element(media).not.toBeChecked();
  await media.click();
  await work.click();
  await expect.element(media).toBeChecked();
  await expect.element(work).not.toBeChecked();
  await expect.element(screen.getByRole('button', { name: 'Save & apply' })).toBeEnabled();
  expect(router.stage).not.toHaveBeenCalled();
});
