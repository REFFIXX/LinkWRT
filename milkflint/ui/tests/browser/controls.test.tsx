// Fan & Lights: the switch on the side, the lights, and what the router refuses.
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ControlsPage } from '@/features/controls/page';
import * as api from '@/features/controls/api';

const state: api.Controls = {
  fan: { own: [40, 85, 115], temps: [40, 85, 115], level: 0, rpm: 0 },
  lights: { on: true },
  switch: { action: null, swap: false, side: 'pressed', on: null },
  choices: { vpn: true, guest: false, wifi: true, lights: true },
};
vi.mock('@/features/controls/api', { spy: true });
afterEach(() => {
  vi.resetAllMocks();
});

test('the switch gets a job, and the page says what moving it does', async () => {
  const now = structuredClone(state);
  vi.mocked(api.getControls).mockImplementation(() => Promise.resolve(structuredClone(now)));
  vi.mocked(api.setSwitch).mockImplementation((action, swap) => {
    now.switch = { action, swap, side: 'pressed', on: true };
    return Promise.resolve(structuredClone(now));
  });
  const screen = await render(<ControlsPage />);
  await expect.element(screen.getByText('No action is assigned to the side switch.')).toBeVisible();
  await screen.getByRole('combobox', { name: 'Switch action' }).click();
  await expect
    .element(screen.getByRole('option', { name: 'Guest Wi-Fi (add a guest network first)' }))
    .toHaveAttribute('aria-disabled', 'true');
  await screen.getByRole('option', { name: 'VPN', exact: true }).click();
  await expect.element(screen.getByText('Current position: On. Move the switch to turn the VPN off.')).toBeVisible();
  await screen.getByRole('button', { name: 'Reverse switch positions' }).click();
  await expect.element(screen.getByText('Current position: Off. Move the switch to turn the VPN on.')).toBeVisible();
  expect(vi.mocked(api.setSwitch).mock.calls).toEqual([
    ['vpn', false],
    ['vpn', true],
  ]);
});

test('a refusal is shown, and the lights stay as they were', async () => {
  vi.mocked(api.getControls).mockResolvedValue(state);
  vi.mocked(api.setLights).mockRejectedValue(new Error('The router could not save this.'));
  const screen = await render(<ControlsPage />);
  await screen.getByRole('switch', { name: 'Router LEDs' }).click();
  await expect.element(screen.getByText('The router could not save this.')).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Router LEDs' })).toBeChecked();
});

test('a router with only a fan shows only that', async () => {
  vi.mocked(api.getControls).mockResolvedValue({ ...state, lights: null, switch: null });
  const screen = await render(<ControlsPage />);
  await expect.element(screen.getByText('Low from 40 °C · Medium from 85 °C · High from 115 °C')).toBeVisible();
  await expect.element(screen.getByText('Side switch')).not.toBeInTheDocument();
});
