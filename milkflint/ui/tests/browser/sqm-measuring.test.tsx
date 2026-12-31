// Measuring the line stops Smart Queue on purpose, so the page doesn't call
// that a fault; a CAKE that doesn't come back after it still is one.
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as Live from '@/features/sqm/live';
import type * as Measure from '@/features/sqm/measure';
import { SqmPage } from '@/features/sqm/page';
import type * as Network from '@/lib/api/network';
import type * as Uci from '@/lib/api/uci';

const router = vi.hoisted((): { phase: string } => ({ phase: 'failed' }));
vi.mock('@/features/sqm/live', async (importOriginal) => ({
  ...(await importOriginal<typeof Live>()),
  // no CAKE anywhere
  useSqmLive: () => ({ data: { directions: [], net: { qdiscs: [], queues: [], rps: [], cpus: [] } }, error: undefined }),
}));
vi.mock('@/features/sqm/picture', () => ({ QueuePicture: () => null }));
vi.mock('@/features/sqm/queues', () => ({ QueuesCard: () => null }));
vi.mock('@/features/sqm/measure', async (importOriginal) => ({
  ...(await importOriginal<typeof Measure>()),
  startMeasure: () => {
    router.phase = 'down';
    return Promise.resolve();
  },
  getMeasured: () => Promise.resolve({ phase: router.phase, at: router.phase === 'done' ? 2 : 1, down: 100_000, up: 30_000 }),
}));
vi.mock('@/lib/api/network', async (importOriginal) => ({
  ...(await importOriginal<typeof Network>()),
  getInterfaces: () => Promise.resolve([{ interface: 'wan', up: true, proto: 'dhcp', l3_device: 'eth1' }]),
  getDevices: () => Promise.resolve({ eth1: {} }),
}));
vi.mock('@/lib/api/uci', async (importOriginal) => ({
  ...(await importOriginal<typeof Uci>()),
  getConfig: (config: string) =>
    Promise.resolve(
      config === 'sqm'
        ? [{ '.name': 'wan', '.type': 'queue', enabled: '1', interface: 'eth1', download: '0', upload: '27000', qdisc: 'cake' }]
        : [],
    ),
}));

afterEach(async () => {
  router.phase = 'failed';
  await cleanup();
});

test('no warning while the line is measured; one if CAKE stays away after', { timeout: 45_000 }, async () => {
  const screen = await render(
    <TooltipProvider>
      <SqmPage />
    </TooltipProvider>,
  );
  const warning = screen.getByText('Smart Queue isn’t running as saved');
  await screen.getByRole('button', { name: 'Measure', exact: true }).click();
  await expect.element(screen.getByText(/Filling the download…/)).toBeVisible();
  // past the 10 s a problem has to last
  await new Promise((done) => setTimeout(done, 12_000));
  await expect.element(warning).not.toBeInTheDocument();

  router.phase = 'done';
  await expect.element(screen.getByText('Turn on with these limits'), { timeout: 5000 }).toBeVisible();
  await expect.element(warning).not.toBeInTheDocument();
  await expect.element(warning, { timeout: 15_000 }).toBeVisible();
});

test('a page opened while the line is measured follows that run, without a warning', { timeout: 45_000 }, async () => {
  router.phase = 'up';
  const screen = await render(
    <TooltipProvider>
      <SqmPage />
    </TooltipProvider>,
  );
  const warning = screen.getByText('Smart Queue isn’t running as saved');
  await expect.element(screen.getByText(/Filling the upload…/)).toBeVisible();
  await new Promise((done) => setTimeout(done, 12_000));
  await expect.element(warning).not.toBeInTheDocument();

  router.phase = 'done';
  await expect.element(warning, { timeout: 15_000 }).toBeVisible();
});
