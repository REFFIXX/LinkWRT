// milkflint.devices: first-seen / last-seen persisted on the router.
import { z } from 'zod';
import { call } from '@/lib/ubus';
import { macKey, type FirstSeenStore } from './first-seen';

const sighting = z.object({
  mac: z.string(),
  first_seen: z.number(),
  last_seen: z.number(),
  hidden: z.boolean().optional(),
});

const reply = z
  .object({
    now: z.number().optional(),
    retain: z.number().optional(),
    devices: z.array(sighting).optional(),
    seen: z.record(z.string(), z.number().nonnegative()).optional(),
    error: z.string().optional(),
  })
  .loose();

function toStore(devices: z.output<typeof sighting>[] | undefined): FirstSeenStore {
  const out: Record<string, { firstSeen: number; lastSeen: number; hidden: boolean }> = {};
  for (const d of devices ?? []) {
    out[macKey(d.mac)] = { firstSeen: d.first_seen, lastSeen: d.last_seen, hidden: d.hidden === true };
  }
  return out;
}

/** Refresh last-seen for online MACs and return the whole store (after 30-day forget). */
export async function syncFirstSeen(seen: readonly string[]): Promise<{ store: FirstSeenStore; seen: Record<string, number> }> {
  const r = await call('milkflint.devices', 'sync', { seen: [...seen] }, reply).catch(() => undefined);
  if (r?.error !== undefined || r === undefined) return { store: {}, seen: {} };
  return { store: toStore(r.devices), seen: r.seen ?? {} };
}

/** The port of each wired device by MAC, with its link in bit/s. Empty when the router can't tell. */
export async function getWiredPorts(): Promise<Map<string, { port: string; rate: number }>> {
  const r = await call(
    'milkflint.devices',
    'ports',
    {},
    z.object({ devices: z.record(z.string(), z.object({ port: z.string(), speed: z.number() })) }),
  ).catch(() => undefined);
  return new Map(Object.entries(r?.devices ?? {}).map(([mac, l]) => [macKey(mac), { port: l.port, rate: l.speed * 1e6 }]));
}

/** Take offline devices off the list. Each comes back when it connects again. */
export async function forgetDevices(macs: readonly string[]): Promise<void> {
  const r = await call(
    'milkflint.devices',
    'forget',
    { macs: [...macs] },
    z.object({ ok: z.boolean(), error: z.string().optional() }),
  );
  if (!r.ok) throw new Error('The router could not clear the offline devices.');
}
