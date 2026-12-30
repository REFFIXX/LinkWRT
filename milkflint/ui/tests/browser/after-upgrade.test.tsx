import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LanguageField } from '@/features/luci-access/language';
import { AfterUpgradeCard } from '@/features/packages/after-upgrade';
import { FromFileCard, type Outcome } from '@/features/packages/from-file';
import { lostByUpgrade } from '@/features/packages/status';

const router = vi.hoisted(() => ({
  calls: [] as string[],
  failure: '',
  packages: {
    enabled: true,
    added: [
      { name: 'htop', file: false },
      { name: 'tachyon', file: true, copy: false },
      { name: 'mine', file: true, copy: true },
    ],
    pending: [] as string[],
    failed: [
      { name: 'tachyon', reason: 'file' },
      { name: 'oldtool', reason: 'ERROR: unable to select packages: oldtool (no such package)' },
    ],
  },
  language: { code: 'auto', busy: false, error: '' },
}));

vi.mock('@/lib/upload', () => ({
  uploadFile: (path: string, file: File) => {
    router.calls.push(`upload ${file.name} to ${path}`);
    return Promise.resolve();
  },
}));
vi.mock('@/lib/ubus', () => ({
  call: (object: string, method: string, args: Record<string, unknown>) => {
    if (method !== 'restore_status' && method !== 'language') router.calls.push(`${method} ${JSON.stringify(args)}`);
    if (method === 'set_restore' && router.failure === 'save') return Promise.resolve({ ...router.packages, error: 'save' });
    if (method === 'set_restore') router.packages = { ...router.packages, enabled: args['enabled'] === true };
    if (method === 'restore')
      router.packages = {
        ...router.packages,
        failed: args['again'] === true ? router.packages.failed.filter((f) => f.reason === 'file' || f.reason === 'kernel') : [],
        pending: args['again'] === true ? ['oldtool'] : router.packages.pending,
      };
    if (method === 'restore' && router.failure === 'start') return Promise.resolve({ ...router.packages, error: 'start' });
    if (method === 'set_language') router.language = { code: String(args['code']), busy: false, error: '' };
    if (method === 'install_file')
      return Promise.resolve({ ok: true, output: 'OK', name: 'tachyon', version: '2.0.4', copy: true });
    return Promise.resolve(object === 'milkflint.luci' ? router.language : router.packages);
  },
}));

const original = structuredClone(router.packages);
beforeEach(() => {
  router.packages = structuredClone(original);
  router.calls = [];
  router.failure = '';
});
afterEach(async () => {
  await cleanup();
});

test('it names what was added and what is not back, and tries again', async () => {
  const screen = await render(
    <TooltipProvider>
      <AfterUpgradeCard changed={undefined} />
    </TooltipProvider>,
  );
  await expect.element(screen.getByText(/It was installed from a file/)).toBeVisible();
  await expect.element(screen.getByText(/Its package source does not have it/)).toBeVisible();
  await expect.element(screen.getByText('tachyon · does not come back')).toBeVisible();
  await expect.element(screen.getByText('mine · from a file')).toBeVisible();
  await screen.getByRole('button', { name: 'Try again' }).click();
  await expect.element(screen.getByText('Putting your packages back')).toBeVisible();
  await expect.element(screen.getByText(/Still to do: oldtool/)).toBeVisible();
  await screen.getByRole('switch', { name: 'Put my packages back' }).click();
  await expect.element(screen.getByRole('switch', { name: 'Put my packages back' })).not.toBeChecked();
  expect(router.calls).toEqual(['restore {"again":true}', 'set_restore {"enabled":false}']);
});

test('LuCI gets the language that is chosen', async () => {
  const screen = await render(
    <TooltipProvider>
      <LanguageField />
    </TooltipProvider>,
  );
  const picker = screen.getByRole('combobox', { name: 'LuCI language' });
  await expect.element(picker).toHaveTextContent('Same as the browser');
  await picker.click();
  await screen.getByRole('option', { name: 'Русский' }).click();
  await expect.element(picker).toHaveTextContent('Русский');
  expect(router.calls).toEqual(['set_language {"code":"ru"}']);
});

test('a package from a file is installed after a yes', async () => {
  const done: Outcome[] = [];
  const screen = await render(
    <TooltipProvider>
      <FromFileCard busy={false} onDone={(o) => done.push(o)} />
    </TooltipProvider>,
  );
  const picker = screen.getByLabelText('Package file');
  await picker.upload(new File(['x'], 'tachyon_2.0.4.apk'));
  await expect.element(screen.getByText('Install tachyon_2.0.4.apk?')).toBeVisible();
  expect(router.calls).toEqual([]);
  await screen.getByRole('button', { name: 'Install', exact: true }).click();
  await expect.poll(() => done).toHaveLength(1);
  expect(done[0]?.title).toBe('Installed tachyon. It comes back after an upgrade');
  expect(router.calls).toEqual(['upload tachyon_2.0.4.apk to /tmp/milkflint-package.apk', 'install_file {}']);
});

test('what an upgrade takes away for good', () => {
  expect(lostByUpgrade({ ...router.packages, enabled: true } as never)).toEqual(['tachyon']);
  expect(lostByUpgrade({ ...router.packages, enabled: false } as never)).toEqual(['htop', 'tachyon', 'mine']);
});

test('local files and kernel modules have instructions instead of a download retry', async () => {
  router.packages.failed = [
    { name: 'tachyon', reason: 'file' },
    { name: 'kmod-usb', reason: 'kernel' },
  ];
  const screen = await render(
    <TooltipProvider>
      <AfterUpgradeCard changed={undefined} />
    </TooltipProvider>,
  );
  await expect.element(screen.getByText(/Kernel modules only work/)).toBeVisible();
  await expect.element(screen.getByText(/It was installed from a file/)).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
});

test('dismiss leaves pending installs running', async () => {
  router.packages.pending = ['waiting'];
  const screen = await render(
    <TooltipProvider>
      <AfterUpgradeCard changed={undefined} />
    </TooltipProvider>,
  );
  await expect.element(screen.getByText(/Still to do: waiting/)).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  await screen.getByRole('button', { name: 'Dismiss' }).click();
  await expect.element(screen.getByText('Not back after the upgrade')).not.toBeInTheDocument();
  await expect.element(screen.getByText(/Still to do: waiting/)).toBeVisible();
  expect(router.calls).toEqual(['restore {"again":false}']);
});
test('a refused preference leaves the original switch visible', async () => {
  router.failure = 'save';
  const screen = await render(
    <TooltipProvider>
      <AfterUpgradeCard changed={undefined} />
    </TooltipProvider>,
  );
  const toggle = screen.getByRole('switch', { name: 'Put my packages back' });
  await toggle.click();
  await expect.element(screen.getByText(/Could not save package settings/)).toBeVisible();
  await expect.element(toggle).toBeChecked();
});
test('after a failed start the same pending queue can be started again', async () => {
  router.failure = 'start';
  const screen = await render(
    <TooltipProvider>
      <AfterUpgradeCard changed={undefined} />
    </TooltipProvider>,
  );
  const retry = screen.getByRole('button', { name: 'Try again' });
  await retry.click();
  await expect.element(screen.getByText('Package installation did not start')).toBeVisible();
  router.failure = '';
  await retry.click();
  await expect.element(screen.getByText('Putting your packages back')).toBeVisible();
  await expect.element(screen.getByText(/It was installed from a file/)).toBeVisible();
  expect(router.calls).toEqual(['restore {"again":true}', 'restore {"again":true}']);
});
