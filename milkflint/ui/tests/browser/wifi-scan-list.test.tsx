import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { ScannedNetwork } from '@/features/wifi-scan/api';
import { NetworkList } from '@/features/wifi-scan/list';
import type { BandId } from '@/features/wifi-scan/spectrum';

const network = (ssid: string, band: ScannedNetwork['band']): ScannedNetwork => ({
  bssid: `02:00:00:00:00:${band === '2g' ? '02' : '05'}`,
  ssid,
  mhz: band === '2g' ? 2412 : 5180,
  band,
  channel: band === '2g' ? 1 : 36,
  width: 20,
  center: band === '2g' ? 2412 : 5180,
  signal: -50,
  standard: 'ax',
  security: { privacy: false },
  radio: 'phy0',
});

test('a band shows only its own networks, and all of them come back', async () => {
  await page.viewport(390, 844);
  const nothing = (): void => undefined;
  const nearby = (bands: BandId[]) => (
    <NetworkList
      stale={false}
      blips={[network('Garden', '2g'), network('Attic', '5g')].map((n) => ({ network: n, shares: false, sameName: false }))}
      bands={bands}
      scanned
      focused={undefined}
      selected={undefined}
      onFocus={nothing}
      onSelect={nothing}
    />
  );
  const screen = await render(nearby(['2g', '5g']));
  const list = screen.getByRole('list', { name: 'Networks' });
  await screen.getByRole('button', { name: '5 GHz', exact: true }).click();
  await expect.element(list.getByText('Attic')).toBeVisible();
  await expect.element(list.getByText('Garden')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', { name: '5 GHz', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await screen.getByRole('button', { name: 'All bands' }).click();
  await expect.element(list.getByText('Garden')).toBeVisible();
  // the band of the filter is gone, and the filter with it
  await screen.getByRole('button', { name: '5 GHz', exact: true }).click();
  await screen.rerender(nearby(['2g']));
  await expect.element(list.getByText('Garden')).toBeVisible();
});
