import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { page as browserPage } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import * as api from '@/features/vpn-client/api';
import { blankForm } from '@/features/vpn-client/model';
import { VpnClientPage } from '@/features/vpn-client/page';
import { profileFromForm } from '@/features/vpn-client/profiles';
import * as profiles from '@/features/vpn-client/profiles-api';
import * as wg from '@/lib/api/wireguard';

vi.mock('@/features/vpn-client/api', { spy: true });
vi.mock('@/features/vpn-client/profiles-api', { spy: true });
vi.mock('@/lib/api/wireguard', { spy: true });
afterEach(async () => {
  await cleanup();
  vi.resetAllMocks();
});

async function page(canCheck: boolean) {
  const form = {
    ...blankForm({ sqm: false, wanRates: undefined }),
    privateKey: 'a'.repeat(42) + 'A=',
    publicKey: 'b'.repeat(42) + 'E=',
    addresses: ['10.64.0.2/32'],
    endpointHost: 'vpn.example',
  };
  vi.mocked(api.loadClient).mockResolvedValue({
    installed: true,
    exists: true,
    form,
    peerSection: 'wg_out_server',
    present: { network: [], firewall: [], sqm: undefined, milkflint: [] },
    presentDhcp: [],
    wanZone: 'wan',
    lanZone: 'lan',
    guestZones: [],
    devices: [],
    sqm: false,
    wanRates: undefined,
    lan: undefined,
    taken: [],
    profiles: {
      active: 'first',
      profiles: [
        profileFromForm(form, 'First', 'first'),
        profileFromForm({ ...form, privateKey: 'c'.repeat(42) + 'I=' }, 'Spare', 'spare'),
      ],
    },
  });
  vi.mocked(wg.getWgStatus).mockResolvedValue({
    installed: true,
    now: 0,
    interfaces: [],
    client: {
      enabled: true,
      kill_switch: true,
      connected: true,
      stale: false,
      handshake_age: 0,
      profile: 'First',
      can_check: canCheck,
    },
  });
  return render(
    <TooltipProvider>
      <VpnClientPage />
    </TooltipProvider>,
  );
}

test('the client page identifies outgoing VPN traffic and explains what removal does', async () => {
  await browserPage.viewport(360, 800);
  const screen = await page(true);
  await expect.element(screen.getByRole('heading', { name: 'WireGuard Client', level: 1 })).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Enable WireGuard client' })).toBeVisible();
  await expect.element(screen.getByText(/Connect to a WireGuard or AmneziaWG server/)).toBeVisible();
  await screen.getByRole('button', { name: 'Remove WireGuard client' }).click();
  const dialog = screen.getByRole('dialog');
  await expect
    .element(
      dialog.getByText(
        /kill switch\. All devices will connect directly to the internet\. To keep these settings, disable the client instead\./,
      ),
    )
    .toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect.element(dialog).not.toBeInTheDocument();
});

test('Check shows the answer on the spare profile and leaves the first one active', async () => {
  vi.mocked(profiles.checkProfile).mockResolvedValue({ state: 'ready', device: 'wan0' });
  const screen = await page(true);
  await screen.getByRole('button', { name: 'Spare', exact: true }).click();
  await screen.getByRole('button', { name: 'Check', exact: true }).click();
  await expect.element(screen.getByText('Ready · wan0')).toBeVisible();
  await expect.element(screen.getByText('Active', { exact: true })).toBeVisible();
  expect(vi.mocked(profiles.checkProfile).mock.calls).toEqual([['spare']]);
  expect(profiles.saveAndApplyProfiles).not.toHaveBeenCalled();
});

test('a router without network namespaces has no Check', async () => {
  const screen = await page(false);
  await screen.getByRole('button', { name: 'Spare', exact: true }).click();
  await expect.element(screen.getByRole('button', { name: 'Check', exact: true })).not.toBeInTheDocument();
});
