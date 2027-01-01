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

const quietHoursSchema = z.object({
  enabled: z.boolean(),
  from: z.string(),
  until: z.string(),
  blink: z.boolean(),
  active: z.boolean(),
  legacyTasks: z.boolean().optional(),
});
export type QuietHours = z.output<typeof quietHoursSchema>;
export type QuietHoursSettings = Pick<QuietHours, 'enabled' | 'from' | 'until' | 'blink'>;

export const controlsSchema = z.object({
  fan: fanSchema.nullable(),
  lights: z.object({ on: z.boolean(), connection: z.boolean().nullable(), quietHours: quietHoursSchema.optional() }).nullable(),
  switch: switchSchema.nullable(),
  choices: z.record(z.enum(ACTIONS), z.boolean()),
});
export type Controls = z.output<typeof controlsSchema>;

export const getControls = (): Promise<Controls> => call('milkflint.controls', 'status', {}, controlsSchema);

const ERRORS: Record<string, string> = {
  missing: 'That is not set up on this router yet.',
  input: 'The router refused this choice.',
  write: 'The router could not save this.',
};
const answer = z.union([controlsSchema, z.object({ error: z.string() })]);

async function change(method: string, args: Record<string, unknown>): Promise<Controls> {
  const r = await call('milkflint.controls', method, args, answer);
  if ('error' in r) throw new Error(ERRORS[r.error] ?? 'The router could not change this.');
  return r;
}

export const setLights = (on: boolean): Promise<Controls> => change('lights', { on });
export const setConnection = (on: boolean): Promise<Controls> => change('connection', { on });
export const setQuietHours = (settings: QuietHoursSettings): Promise<Controls> => change('quiet_hours', settings);
export const setSwitch = (action: Action | null, swap: boolean): Promise<Controls> =>
  change('switch', { action: action ?? '', swap });

/** The words for what the switch can turn on and off. */
export const ACTION_TEXT: Record<Action, { label: string; name: string; first?: string }> = {
  vpn: { label: 'VPN', name: 'the VPN', first: 'set up Send Through a VPN first' },
  guest: { label: 'Guest Wi-Fi', name: 'guest Wi-Fi', first: 'add a guest network first' },
  wifi: { label: 'Wi-Fi', name: 'Wi-Fi' },
  lights: { label: 'Lights', name: 'the lights' },
};

/** What the switch does now, in one sentence. */
export function switchText(s: SideSwitch): string {
  if (s.action === null) return 'Moving the switch does nothing now.';
  const name = ACTION_TEXT[s.action].name;
  if (s.side === null)
    return `The router learns the position of the switch when you move it. From then on it turns ${name} on and off.`;
  const on = (s.side === 'pressed') !== s.swap;
  return `The switch is at ${on ? 'On' : 'Off'}. Move it to turn ${name} ${on ? 'off' : 'on'}.`;
}
