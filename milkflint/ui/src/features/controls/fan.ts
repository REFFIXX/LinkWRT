import { tr } from '@/lib/i18n';
// The fan of the router: the CPU temperatures, in °C, at which it goes to low,
// medium, and high. The router checks them again (features/tuning/bin/fan.uc).
import { z } from 'zod';
import { call } from '@/lib/ubus';

export const fanSchema = z.object({
  /** The board's own: the warmest that is allowed. */
  own: z.array(z.number()).length(3).default([60, 80, 110]),
  temps: z.array(z.number()).length(3),
  /** 0 is off, 3 is high */
  level: z.number().nullish(),
  rpm: z.number().nullish(),
});
export type Fan = z.output<typeof fanSchema>;

export const FAN_SPEEDS = ['Low', 'Medium', 'High'] as const;

/** Quiet is the board's own. A board whose fan starts very early keeps that in the other two. */
export function fanModes(own: readonly number[]): { id: string; label: string; temps: number[] }[] {
  const upTo = (temps: number[]): number[] => temps.map((t, i) => Math.min(t, own[i] ?? t));
  return [
    { id: 'quiet', label: 'Quiet (default)', temps: [...own] },
    { id: 'cooler', label: 'Cooler', temps: upTo([52, 65, 80]) },
    { id: 'coolest', label: 'Coolest', temps: upTo([45, 55, 70]) },
  ];
}

export function fanModeOf(temps: readonly number[], own: readonly number[]): string {
  return fanModes(own).find((m) => m.temps.join(' ') === temps.join(' '))?.id ?? 'own';
}

/** Why the fan can't have these temperatures. */
export function fanError(temps: readonly string[], own: readonly number[]): string | undefined {
  const least = Math.min(45, own[0] ?? 45);
  const n = temps.map((t) => (/^\d{2,3}$/.test(t) ? Number(t) : NaN));
  if (n.length !== 3 || n.some((t) => Number.isNaN(t))) return tr('Three whole numbers in °C.');
  const [low = 0, medium = 0, high = 0] = n;
  if (low < least) return tr('Low starts at {0} °C or more.', String(least));
  const late = n.findIndex((t, i) => t > (own[i] ?? 0));
  if (late >= 0) return tr('{0} starts at {1} °C or less.', FAN_SPEEDS[late] ?? '', String(own[late]));
  if (medium < low + 5 || high < medium + 5) return tr('Each speed starts at least 5 °C above the one before.');
  return undefined;
}

const ERRORS: Record<string, string> = {
  temperatures: 'The router refused these temperatures.',
  fan: 'The fan did not take these temperatures. It has its normal ones.',
  write: 'The router could not save this.',
};

export async function saveFan(temps: readonly number[]): Promise<Fan> {
  const [low, medium, high] = temps;
  const r = await call(
    'milkflint.tuning',
    'fan',
    { low, medium, high },
    z.object({ error: z.string().optional(), fan: fanSchema.nullish() }),
  );
  if (r.fan === undefined || r.fan === null) throw new Error(ERRORS[r.error ?? ''] ?? tr('The router could not change the fan.'));
  return r.fan;
}
