import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as Api from '@/features/notifications/api';
import { NotificationsPage } from '@/features/notifications/page';

const router = vi.hoisted(() => ({
  settings: {
    enabled: false,
    server: 'https://ntfy.sh',
    topic: '',
    token_set: true,
    new_device: true,
    internet_down: true,
    firmware: true,
    attack: true,
    weekly: true,
    interface_down: false,
    public_address: false,
  },
  saves: [] as unknown[],
  tests: [] as unknown[],
}));

vi.mock('@/features/notifications/api', async (importOriginal) => {
  const real = await importOriginal<typeof Api>();
  return {
    ...real,
    getNotificationSettings: () => Promise.resolve({ ...router.settings }),
    saveNotificationSettings: (value: Api.NotificationSettings & { token: string }) => {
      router.saves.push(value);
      const { token, ...settings } = value;
      router.settings = { ...settings, token_set: value.token_set ? token !== '' : router.settings.token_set };
      return Promise.resolve();
    },
    sendTestNotification: (value?: Api.TestNotificationInput) => {
      router.tests.push(value ?? {});
      return Promise.resolve();
    },
  };
});

beforeEach(() => {
  router.settings = {
    enabled: false,
    server: 'https://ntfy.sh',
    topic: '',
    token_set: true,
    new_device: true,
    internet_down: true,
    firmware: true,
    attack: true,
    weekly: true,
    interface_down: false,
    public_address: false,
  };
  router.saves = [];
  router.tests = [];
});

afterEach(async () => {
  await cleanup();
});

async function drawPage(): Promise<Awaited<ReturnType<typeof render>>> {
  const screen = await render(
    <TooltipProvider>
      <NotificationsPage />
    </TooltipProvider>,
  );
  await expect.element(screen.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  return screen;
}

test('saved token stays hidden and ordinary saves preserve it', async () => {
  const screen = await drawPage();
  const token = screen.getByLabelText('Access token');
  await expect.element(token).toHaveValue('');
  await expect.element(token).toHaveAttribute('placeholder', 'Saved on router');

  await screen.getByLabelText('Topic').fill('private-router-topic');
  await screen.getByRole('button', { name: 'Save notifications' }).click();

  await vi.waitFor(() => {
    expect(router.saves).toHaveLength(1);
  });
  expect(router.saves[0]).toMatchObject({ topic: 'private-router-topic', token: '', token_set: false });
  await expect.element(screen.getByText('Notification settings saved.')).toBeVisible();
  await expect.element(screen.getByLabelText('Topic')).toHaveValue('private-router-topic');
  await expect.element(screen.getByRole('heading', { name: 'ntfy connection' })).toBeVisible();
});

test('test notification is available after entering a topic', async () => {
  const screen = await drawPage();
  await screen.getByLabelText('Topic').fill('private-router-topic');
  await screen.getByRole('button', { name: 'Send test' }).click();

  await vi.waitFor(() => {
    expect(router.tests).toHaveLength(1);
  });
  expect(router.tests[0]).toMatchObject({
    server: 'https://ntfy.sh',
    topic: 'private-router-topic',
    token: '',
    token_set: false,
  });
  await expect.element(screen.getByText('Test notification sent.')).toBeVisible();
});

test('each alert has its own switch, and a save keeps the others', async () => {
  const screen = await drawPage();
  await screen.getByLabelText('Topic').fill('private-router-topic');
  await screen.getByRole('switch', { name: 'An attack is blocked' }).click();
  await screen.getByRole('button', { name: 'Save notifications' }).click();
  await vi.waitFor(() => {
    expect(router.saves).toHaveLength(1);
  });
  expect(router.saves[0]).toMatchObject({
    attack: false,
    internet_down: true,
    firmware: true,
    weekly: true,
    interface_down: false,
    public_address: false,
  });
});

test('a different server cannot use the saved token', async () => {
  const screen = await drawPage();
  await screen.getByLabelText('Topic').fill('alerts');
  await screen.getByLabelText('ntfy server URL').fill('https://example.org');
  const send = screen.getByRole('button', { name: 'Send test' });
  await expect.element(send).toBeDisabled();
  await expect.element(screen.getByRole('button', { name: 'Save notifications' })).toBeDisabled();
  await expect
    .element(screen.getByLabelText('Access token'))
    .toHaveAccessibleDescription('Enter a token for the new server or remove the saved token.');
  expect(router.tests).toHaveLength(0);
  await screen.getByLabelText('Access token').fill('test-token');
  await send.click();
  expect(router.tests).toEqual([{ server: 'https://example.org', topic: 'alerts', token: 'test-token', token_set: true }]);
  expect(router.saves).toHaveLength(0);
});

test('invalid topics and server addresses do not reach the router', async () => {
  const screen = await drawPage();
  const send = screen.getByRole('button', { name: 'Send test' });
  const save = screen.getByRole('button', { name: 'Save notifications' });
  await expect.element(save).toBeDisabled();
  await screen.getByLabelText('Topic').fill('bad/topic');
  await expect.element(send).toBeDisabled();
  await expect.element(save).toBeDisabled();
  await expect
    .element(screen.getByLabelText('Topic'))
    .toHaveAccessibleDescription('Use 1 to 128 letters, digits, hyphens or underscores.');
  await screen.getByLabelText('Topic').fill('alerts');
  await screen.getByLabelText('Access token').fill('test-token');
  for (const address of ['https://example.org:65536', 'http://example.org:0', 'https://example.org?topic=x']) {
    await screen.getByLabelText('ntfy server URL').fill(address);
    await expect.element(send).toBeDisabled();
    await expect.element(save).toBeDisabled();
  }
  await screen.getByLabelText('ntfy server URL').fill('https://example.org:8443/services/ntfy/');
  await expect.element(send).toBeEnabled();
  await expect.element(save).toBeEnabled();
  expect(router.tests).toHaveLength(0);
  expect(router.saves).toHaveLength(0);
});

test('changing a path on the same host requires removing or replacing the token', async () => {
  const screen = await drawPage();
  await screen.getByLabelText('Topic').fill('alerts');
  await screen.getByLabelText('ntfy server URL').fill('https://ntfy.sh/another/path');
  const save = screen.getByRole('button', { name: 'Save notifications' });
  await expect.element(save).toBeDisabled();
  await screen.getByRole('switch', { name: 'Remove the saved token' }).click();
  await save.click();
  expect(router.saves[0]).toMatchObject({ token_set: true, token: '', server: 'https://ntfy.sh/another/path' });
});
