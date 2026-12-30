// The fan, the lights, and the switch on the side (features/controls/rpcd.uc).
import { z } from 'zod';
import { call } from '@/lib/ubus';
import { fanSchema } from './fan';

export const ACTIONS = ['vpn', 'guest', 'wifi', 'lights'] as const;
export type Action = (typeof ACTIONS)[number];

const switchSchema = z.object({
  action: z.enum(ACTIONS).nullable(),
  /** The other side is on. */
  swap: z.boolean(),
  /** Where it is now; null until the kernel told it. */
  side: z.enum(['pressed', 'released']).nullable(),
  /** What it turns is on now. */
  on: z.boolean().nullable(),
});
export type SideSwitch = z.output<typeof switchSchema>;

export const controlsSchema = z.object({
  fan: fanSchema.nullable(),
  lights: z.object({ on: z.boolean() }).nullable(),
  switch: switchSchema.nullable(),
  choices: z.record(z.enum(ACTIONS), z.boolean()),
});
export type Controls = z.output<typeof controlsSchema>;

export const getControls = (): Promise<Controls> => call('milkflint.controls', 'status', {}, controlsSchema);

const ERRORS: Record<string, string> = {
  missing: 'Set up this feature before assigning it to the switch.',
  input: 'The router rejected this setting.',
  write: 'Couldn’t save the hardware settings.',
};
const answer = z.union([controlsSchema, z.object({ error: z.string() })]);

async function change(method: string, args: Record<string, unknown>): Promise<Controls> {
  const r = await call('milkflint.controls', method, args, answer);
  if ('error' in r) throw new Error(ERRORS[r.error] ?? 'Couldn’t apply the hardware settings.');
  return r;
}

export const setLights = (on: boolean): Promise<Controls> => change('lights', { on });
export const setSwitch = (action: Action | null, swap: boolean): Promise<Controls> =>
  change('switch', { action: action ?? '', swap });

/** The words for what the switch can turn on and off. */
export const ACTION_TEXT: Record<Action, { label: string; name: string; first?: string }> = {
  vpn: { label: 'VPN', name: 'the VPN', first: 'set up the WireGuard client first' },
  guest: { label: 'Guest Wi-Fi', name: 'guest Wi-Fi', first: 'add a guest network first' },
  wifi: { label: 'Wi-Fi', name: 'Wi-Fi' },
  lights: { label: 'Lights', name: 'the lights' },
};

/** What the switch does now, in one sentence. */
export function switchText(s: SideSwitch): string {
  if (s.action === null) return 'No action is assigned to the side switch.';
  const name = ACTION_TEXT[s.action].name;
  if (s.side === null) return `Move the switch once so the router can detect its position. The switch will then control ${name}.`;
  const on = (s.side === 'pressed') !== s.swap;
  return `Current position: ${on ? 'On' : 'Off'}. Move the switch to turn ${name} ${on ? 'off' : 'on'}.`;
}
