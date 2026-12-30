import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { StartupPage } from '@/features/startup/page';
vi.mock('@/features/startup/api', () => ({
  getRcLocal: () => Promise.resolve(''),
  listServices: () =>
    Promise.resolve(['mesh11sd', 'example'].map((name) => ({ name, start: 90, enabled: true, running: true, required: false }))),
  serviceAction: vi.fn(),
  setRcLocal: vi.fn(),
}));
afterEach(async () => {
  await cleanup();
  await page.viewport(1400, 1000);
});
test.each([375, 1200])('Mesh owns the mesh11sd switch at %i px', async (width) => {
  await page.viewport(width, 800);
  const screen = await render(
    <TooltipProvider>
      <StartupPage />
    </TooltipProvider>,
  );
  await expect.element(screen.getByRole('link', { name: 'Manage on Mesh' })).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'mesh11sd at boot' })).toBeDisabled();
  await expect.element(screen.getByRole('switch', { name: 'example at boot' })).toBeEnabled();
});
