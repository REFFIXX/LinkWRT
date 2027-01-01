// Fan & Lights: the switch on the side, the lights, and what the router refuses.
import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ControlsPage } from '@/features/controls/page';
import * as api from '@/features/controls/api';

const state: api.Controls = {
  fan: { own: [40, 85, 115], temps: [40, 85, 115], level: 0, rpm: 0 },
  lights: { on: true, connection: null },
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
  await expect.element(screen.getByText('Moving the switch does nothing now.')).toBeVisible();
  await screen.getByRole('combobox', { name: 'It turns on and off' }).click();
  await expect
    .element(screen.getByRole('option', { name: 'Guest Wi-Fi (add a guest network first)' }))
    .toHaveAttribute('aria-disabled', 'true');
  await screen.getByRole('option', { name: 'VPN', exact: true }).click();
  await expect.element(screen.getByText('The switch is at On. Move it to turn the VPN off.')).toBeVisible();
  await screen.getByRole('button', { name: 'Swap the two sides' }).click();
  await expect.element(screen.getByText('The switch is at Off. Move it to turn the VPN on.')).toBeVisible();
  expect(vi.mocked(api.setSwitch).mock.calls).toEqual([
    ['vpn', false],
    ['vpn', true],
  ]);
});

test('a refusal is shown, and the lights stay as they were', async () => {
  vi.mocked(api.getControls).mockResolvedValue(state);
  vi.mocked(api.setLights).mockRejectedValue(new Error('The router could not save this.'));
  const screen = await render(<ControlsPage />);
  await expect.element(screen.getByText('Show the connection status')).not.toBeInTheDocument();
  await screen.getByRole('switch', { name: 'Lights on the router' }).click();
  await expect.element(screen.getByText('The router could not save this.')).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Lights on the router' })).toBeChecked();
});

test('the lights can show the connection even when they are off for the night', async () => {
  const now = { ...state, lights: { on: false, connection: false } };
  vi.mocked(api.getControls).mockImplementation(() => Promise.resolve(structuredClone(now)));
  vi.mocked(api.setConnection).mockImplementation((on) => {
    now.lights.connection = on;
    return Promise.resolve(structuredClone(now));
  });
  const screen = await render(<ControlsPage />);
  const choice = screen.getByRole('switch', { name: 'Show the connection status' });
  await expect.element(choice).not.toBeChecked();
  const legend = screen.getByRole('list', { name: 'Connection status' });
  await expect.element(legend).toBeVisible();
  const rows = Array.from(legend.element().querySelectorAll('li'));
  const look = rows.map((row) => getComputedStyle(row.querySelector('span') ?? row));
  expect(rows.map((row) => row.textContent)).toEqual([
    'White – Internet without the VPN',
    'Blue – Internet through the VPN',
    'Blinking white – No Internet',
    'Blinking blue – The VPN doesn’t answer',
  ]);
  const colors = ['rgb(255, 255, 255)', 'oklch(0.585 0.2 262)'];
  expect(look.map((dot) => dot.backgroundColor)).toEqual([...colors, ...colors]);
  const blink = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'mf-fade-in';
  expect(look.map((dot) => dot.animationName)).toEqual(['none', 'none', blink, blink]);
  await choice.click();
  await expect.element(choice).toBeChecked();
  await expect.element(screen.getByRole('switch', { name: 'Lights on the router' })).not.toBeChecked();
  expect(vi.mocked(api.setConnection).mock.calls).toEqual([[true]]);
});

test('a router with only a fan shows only that', async () => {
  vi.mocked(api.getControls).mockResolvedValue({ ...state, lights: null, switch: null });
  const screen = await render(<ControlsPage />);
  await expect.element(screen.getByText('Low from 40 °C · Medium from 85 °C · High from 115 °C')).toBeVisible();
  await expect.element(screen.getByText('Switch on the side')).not.toBeInTheDocument();
});

test('quiet hours save the interval and the optional fault lights together', { timeout: 12000 }, async () => {
  const quietHours = {
    enabled: false,
    from: '23:00',
    until: '07:00',
    blink: false,
    active: false,
    legacyTasks: true,
  };
  const now: api.Controls = { ...state, lights: { on: true, connection: false, quietHours } };
  vi.mocked(api.getControls).mockImplementation(() => Promise.resolve(structuredClone(now)));
  vi.mocked(api.setQuietHours).mockImplementation((next) => {
    Object.assign(quietHours, next, { active: next.enabled });
    return Promise.resolve(structuredClone(now));
  });
  const screen = await render(<ControlsPage />);
  const toggle = screen.getByRole('switch', { name: 'Do not disturb' });
  await expect.element(toggle).not.toBeChecked();
  await expect.element(screen.getByLabelText('From', { exact: true })).not.toBeInTheDocument();
  await toggle.click();
  await screen.getByLabelText('From', { exact: true }).fill('22:30');
  await screen.getByLabelText('Until', { exact: true }).fill('22:30');
  await screen.getByRole('switch', { name: 'Blink for connection problems' }).click();
  await screen.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.element(screen.getByText('Choose different start and end times.')).toBeVisible();
  expect(api.setQuietHours).not.toHaveBeenCalled();
  await screen.getByLabelText('Until', { exact: true }).fill('06:45');
  await expect.poll(() => vi.mocked(api.getControls).mock.calls.length, { timeout: 7500 }).toBeGreaterThan(1);
  await expect.element(screen.getByLabelText('From', { exact: true })).toHaveValue('22:30');
  await expect.element(screen.getByLabelText('Until', { exact: true })).toHaveValue('06:45');
  await expect.element(screen.getByRole('link', { name: 'Scheduled Tasks' })).toBeVisible();
  await screen.getByRole('button', { name: 'Save', exact: true }).click();
  expect(api.setQuietHours).toHaveBeenCalledExactlyOnceWith({ enabled: true, from: '22:30', until: '06:45', blink: true });
  await expect.element(screen.getByText('Do not disturb is active until 06:45.')).toBeVisible();
  await screen.getByLabelText('Until', { exact: true }).fill('');
  await toggle.click();
  await screen.getByRole('button', { name: 'Save', exact: true }).click();
  expect(api.setQuietHours).toHaveBeenLastCalledWith({ enabled: false, from: '22:30', until: '06:45', blink: true });
  await expect.element(screen.getByText('Do not disturb is active until 06:45.')).not.toBeInTheDocument();
});

test('older controls replies keep the existing scheduled tasks link', async () => {
  vi.mocked(api.getControls).mockResolvedValue(state);
  const screen = await render(<ControlsPage />);
  await expect.element(screen.getByRole('link', { name: 'Scheduled Tasks' })).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Do not disturb' })).not.toBeInTheDocument();
});

test('each switch of the lights stays on the line of its label', async () => {
  const quietHours = { enabled: true, from: '23:00', until: '07:00', blink: false, active: false };
  vi.mocked(api.getControls).mockResolvedValue({ ...state, lights: { on: true, connection: false, quietHours } });
  const screen = await render(
    <div style={{ width: 358 }}>
      <ControlsPage />
    </div>,
  );
  const middle = (e: Element): number => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2;
  for (const name of ['Lights on the router', 'Do not disturb', 'Blink for connection problems', 'Show the connection status']) {
    const toggle = screen.getByRole('switch', { name });
    await expect.element(toggle).toBeVisible();
    const label = document.querySelector(`label[for="${toggle.element().id}"]`);
    expect(label === null ? NaN : Math.abs(middle(toggle.element()) - middle(label)), name).toBeLessThan(12);
  }
});

test('with the lights off nothing that depends on them can be changed, and the saved hours stay', async () => {
  const quietHours = { enabled: true, from: '22:30', until: '06:45', blink: true, active: false };
  const now = { ...state, lights: { on: false, connection: true, quietHours } };
  vi.mocked(api.getControls).mockImplementation(() => Promise.resolve(structuredClone(now)));
  vi.mocked(api.setLights).mockImplementation((on) => {
    now.lights.on = on;
    return Promise.resolve(structuredClone(now));
  });
  const screen = await render(<ControlsPage />);
  const note = screen.getByText('Turn them on to change the settings below.');
  await expect.element(note).toBeVisible();
  for (const name of ['Do not disturb', 'Show the connection status']) {
    await expect.element(screen.getByRole('switch', { name })).toBeDisabled();
    await expect.element(screen.getByRole('switch', { name })).toBeChecked();
  }
  await expect.element(screen.getByLabelText('From', { exact: true })).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', { name: 'Save', exact: true })).not.toBeInTheDocument();
  await screen.getByRole('switch', { name: 'Lights on the router' }).click();
  await expect.element(note).not.toBeInTheDocument();
  await expect.element(screen.getByRole('switch', { name: 'Do not disturb' })).toBeEnabled();
  await expect.element(screen.getByRole('switch', { name: 'Show the connection status' })).toBeEnabled();
  await expect.element(screen.getByLabelText('From', { exact: true })).toHaveValue('22:30');
  // hours that were not saved, and what was wrong with them, go with the lights
  await screen.getByLabelText('Until', { exact: true }).fill('22:30');
  await screen.getByRole('button', { name: 'Save', exact: true }).click();
  const wrong = screen.getByText('Choose different start and end times.');
  await expect.element(wrong).toBeVisible();
  await screen.getByRole('switch', { name: 'Lights on the router' }).click();
  await expect.element(note).toBeVisible();
  await expect.element(wrong).not.toBeInTheDocument();
  await screen.getByRole('switch', { name: 'Lights on the router' }).click();
  await expect.element(screen.getByLabelText('Until', { exact: true })).toHaveValue('06:45');
  await screen.getByRole('switch', { name: 'Do not disturb' }).click();
  await screen.getByRole('switch', { name: 'Lights on the router' }).click();
  await expect.element(note).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Do not disturb' })).toBeChecked();
  expect(api.setQuietHours).not.toHaveBeenCalled();
});

test('a rejected quiet-hours save leaves the router state in place', async () => {
  vi.mocked(api.getControls).mockResolvedValue({
    ...state,
    lights: {
      on: true,
      connection: false,
      quietHours: { enabled: true, from: '23:00', until: '07:00', blink: false, active: true },
    },
  });
  vi.mocked(api.setQuietHours).mockRejectedValue(new Error('The router could not save this.'));
  const screen = await render(<ControlsPage />);
  await screen.getByLabelText('Until', { exact: true }).fill('06:45');
  await screen.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent('The router could not save this.');
  await expect.element(screen.getByText('Do not disturb is active until 07:00.')).toBeVisible();
});

test('after reverting a draft, polling shows settings from another tab', { timeout: 12000 }, async () => {
  const quietHours = { enabled: true, from: '23:00', until: '07:00', blink: false, active: false };
  const now: api.Controls = { ...state, lights: { on: true, connection: false, quietHours } };
  vi.mocked(api.getControls).mockImplementation(() => Promise.resolve(structuredClone(now)));
  const screen = await render(<ControlsPage />);
  const until = screen.getByLabelText('Until', { exact: true });
  await until.fill('06:30');
  await until.fill('07:00');
  await expect.element(screen.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  quietHours.until = '06:45';
  await expect.poll(() => vi.mocked(api.getControls).mock.calls.length, { timeout: 7500 }).toBeGreaterThan(1);
  await expect.element(until).toHaveValue('06:45');
  await expect.element(screen.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
});
