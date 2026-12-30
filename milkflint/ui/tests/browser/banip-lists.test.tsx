import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as Api from '@/features/banip/api';
import { ListsTab } from '@/features/banip/lists';

const router = vi.hoisted(() => ({
  saved: '',
  reads: 0,
  finish: (): void => {
    throw new Error('No save in progress');
  },
}));
vi.mock('@/features/banip/api', async (importOriginal) => ({
  ...(await importOriginal<typeof Api>()),
  getList: (list: string) => {
    if (list === 'allowlist') router.reads++;
    return Promise.resolve({ text: list === 'allowlist' ? router.saved : '', tooBig: false });
  },
  saveList: (_: string, text: string) =>
    new Promise((resolve) => {
      router.finish = () => {
        router.saved = text;
        resolve({ applied: true });
      };
    }),
}));

afterEach(async () => {
  await cleanup();
});

test('an edit during a save survives the reload and Discard uses the submitted list', async () => {
  const screen = await render(
    <TooltipProvider>
      <ListsTab c={{} as Api.BanipConfig} onSaved={vi.fn()} />
    </TooltipProvider>,
  );
  const editor = screen.getByRole('textbox', { name: 'The allowlist, one entry a line' });
  await editor.fill('192.0.2.1');
  const save = screen.getByRole('button', { name: 'Save & apply' });
  await save.click();
  const newer = '192.0.2.1\n192.0.2.2';
  await editor.fill(newer);
  const old = router.reads;
  router.finish();
  await expect.poll(() => router.reads).toBeGreaterThan(old);
  await expect.element(save).toBeEnabled();
  await expect.element(editor).toHaveValue(newer);
  await screen.getByRole('button', { name: 'Discard' }).click();
  await expect.element(editor).toHaveValue('192.0.2.1\n');
  await expect.element(save).not.toBeInTheDocument();
});
