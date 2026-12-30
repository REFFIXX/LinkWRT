import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LogsPage } from '@/features/logs/page';

const log = vi.hoisted(() => ({ read: vi.fn(), events: vi.fn(), enabled: true, installed: true }));
vi.mock('@/features/logs/settings', () => ({ LogSettingsCard: () => null }));
vi.mock('@/features/logs/api', () => ({ getLogStatus: () => Promise.resolve({}), readLog: log.read }));
vi.mock('@/features/firewall-log/api', () => ({
  loadLogStatus: () => Promise.resolve({ installed: log.installed }),
  loadLogSettings: () => Promise.resolve({ enabled: log.enabled }),
  loadLogEvents: log.events,
}));
afterEach(async () => {
  await cleanup();
  window.location.hash = '';
  log.enabled = true;
  log.installed = true;
  vi.resetAllMocks();
});

test('the Firewall tab opens directly, shows events and links to the full log', async () => {
  window.location.hash = '#/logs/firewall';
  log.events.mockResolvedValue({
    rows: [
      {
        time: '10:23',
        source: '192.0.2.1',
        destination: '',
        country: '',
        country_code: '',
        port: 1234,
        protocol: 'tcp',
        verdict: 'blocked',
      },
    ],
  });
  const screen = await render(
    <TooltipProvider>
      <LogsPage />
    </TooltipProvider>,
  );
  await expect.element(screen.getByRole('cell', { name: '192.0.2.1' })).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Open Firewall Log' })).toHaveAttribute('href', '#/firewall-log');
  expect(log.read).not.toHaveBeenCalled();
  expect(log.events).toHaveBeenCalledWith({ verdict: 'all', protocol: 'all', search: '' });
});
test('the Firewall tab explains disabled logging without requesting events', async () => {
  window.location.hash = '#/logs/firewall';
  log.enabled = false;
  const screen = await render(
    <TooltipProvider>
      <LogsPage />
    </TooltipProvider>,
  );
  await expect
    .element(screen.getByText('Firewall Log is off. Turn it on from the Firewall Log page to record inbound probes.'))
    .toBeVisible();
  expect(log.events).not.toHaveBeenCalled();
});

test('a missing package does not request events', async () => {
  window.location.hash = '#/logs/firewall';
  log.installed = false;
  const screen = await render(
    <TooltipProvider>
      <LogsPage />
    </TooltipProvider>,
  );
  await expect.element(screen.getByText('Firewall Log is not installed in this image.')).toBeVisible();
  expect(log.events).not.toHaveBeenCalled();
});
