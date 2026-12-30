import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as Api from '@/features/firewall-log/api';
import type { FirewallLogRow, FirewallLogSettings, FirewallLogStatus } from '@/features/firewall-log/api';
import { FirewallLogPage } from '@/features/firewall-log/page';

const settings: FirewallLogSettings = {
  enabled: false,
  mode: 'verdict',
  ipv6: true,
  other: false,
  geoAuto: true,
};

const status: FirewallLogStatus = {
  installed: true,
  own: false,
  rules: false,
  zone_found: true,
  port_count: 90,
  geoip: false,
  geo_reason: 'no database',
  geo_stale: false,
  update_state: 'idle',
  update_message: '',
  has_key: false,
  account: '',
  zones: false,
};

const row: FirewallLogRow = {
  time: 'Thu Dec 18 01:00:00 2026',
  verdict: 'blocked',
  source: '203.0.113.8',
  destination: '192.0.2.1',
  port: 22,
  protocol: 'TCP',
  country: '',
  country_code: '',
};

const apiMocks = vi.hoisted(() => ({
  syncLog: vi.fn(() => Promise.resolve()),
  updateGeo: vi.fn(() => Promise.resolve()),
  own: false,
}));

vi.mock('@/hooks/use-apply', () => ({
  useApply: (onApplied?: () => void) => ({
    state: { phase: 'idle' as const },
    apply: async (_changes: unknown, options?: { after?: () => Promise<void> }) => {
      await options?.after?.();
      onApplied?.();
    },
    applyAndMove: () => Promise.resolve(),
    reset: () => undefined,
  }),
}));

vi.mock('@/features/firewall-log/api', async () => {
  const actual = await vi.importActual<typeof Api>('@/features/firewall-log/api');
  return {
    ...actual,
    loadLogSettings: vi.fn(() => Promise.resolve({ ...settings, own: apiMocks.own })),
    loadLogStatus: vi.fn(() => Promise.resolve({ ...status, own: apiMocks.own })),
    loadLogEvents: vi.fn(() => Promise.resolve({ total: 1, rows: [row], geoip: false })),
    syncLog: apiMocks.syncLog,
    updateGeo: apiMocks.updateGeo,
  };
});

afterEach(async () => {
  await cleanup();
  apiMocks.own = false;
  status.geoip = false;
  delete status.geo_dbip;
  vi.clearAllMocks();
});

test('Firewall Log shows a dropped connection and saves the switch', async () => {
  const screen = await render(
    <TooltipProvider>
      <FirewallLogPage />
    </TooltipProvider>,
  );

  await expect.element(screen.getByRole('heading', { name: 'Firewall Log' })).toBeVisible();
  await expect.element(screen.getByText('203.0.113.8').first()).toBeVisible();
  await expect.element(screen.getByText(/The country database updates about once a month/)).toBeVisible();

  await screen.getByRole('switch', { name: 'Log dropped connections' }).click();
  await expect.element(screen.getByRole('button', { name: /Save & apply/ })).toBeVisible();
  await screen.getByRole('button', { name: /Save & apply/ }).click();
  await vi.waitFor(() => {
    expect(apiMocks.syncLog).toHaveBeenCalledTimes(1);
  });
});

test('LinkUI has its own log: no Probe mode, and its country list is on Live Traffic', async () => {
  apiMocks.own = true;
  const screen = await render(
    <TooltipProvider>
      <FirewallLogPage />
    </TooltipProvider>,
  );
  await expect.element(screen.getByText(/Live Traffic, under Top countries/)).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Log dropped connections' })).toBeVisible();
  await expect.element(screen.getByText('What gets logged')).not.toBeInTheDocument();
  await screen.getByRole('combobox', { name: 'Verdict' }).click();
  await expect.element(screen.getByRole('option', { name: 'Blocked' })).toBeVisible();
  await expect.element(screen.getByRole('option', { name: 'Probe' })).not.toBeInTheDocument();
});

test.each([true, false])('The country source link follows the active database (DB-IP %s)', async (dbip) => {
  status.geoip = true;
  status.geo_dbip = dbip;
  const screen = await render(
    <TooltipProvider>
      <FirewallLogPage />
    </TooltipProvider>,
  );
  await expect.element(screen.getByText(/Opening a lookup/)).toBeVisible();
  const link = screen.getByRole('link', { name: 'DB-IP' });
  if (dbip) await expect.element(link).toHaveAttribute('href', 'https://db-ip.com');
  else await expect.element(link).not.toBeInTheDocument();
});
