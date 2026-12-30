// milkflint.vpn profiles: named WireGuard configs kept in
// /etc/milkflint/vpn-profiles.json.
import { z } from 'zod';
import { call } from '@/lib/ubus';
import { migrateFromConfig, type ProfileFields, type ProfileStore, syncActiveProfile, type VpnProfile } from './profiles';

const profileSchema = z.object({
  id: z.string(),
  name: z.string(),
  private_key: z.string(),
  addresses: z.array(z.string()),
  mtu: z.string(),
  public_key: z.string(),
  preshared_key: z.string(),
  endpoint_host: z.string(),
  endpoint_port: z.string(),
  keepalive: z.string(),
  dns: z.array(z.string()),
  disguise: z.record(z.string(), z.string()).optional(),
});

const storeSchema = z.object({
  active: z.string().nullable().optional(),
  profiles: z.array(profileSchema).optional(),
  error: z.string().optional(),
});

const refused = z.object({ state: z.literal('error'), reason: z.string() });
const checked = z.union([
  refused,
  z.object({ state: z.literal('dns') }),
  z.object({ state: z.enum(['ready', 'silent', 'blocked']), device: z.string() }),
]);
export type ProfileCheck = z.output<typeof checked>;

export async function checkProfile(id: string): Promise<ProfileCheck> {
  const start = await call('milkflint.vpn', 'check', { id }, z.union([refused, z.object({ at: z.string() })]));
  if ('state' in start) return start;
  const result = z.union([checked, z.object({ state: z.literal('checking') })]);
  for (let i = 0; i < 24; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const answer = await call('milkflint.vpn', 'check_result', { at: start.at }, result);
    if (answer.state !== 'checking') return answer;
  }
  return { state: 'error', reason: 'The check timed out.' };
}

function fromWire(p: z.output<typeof profileSchema>): VpnProfile {
  return {
    id: p.id,
    name: p.name,
    privateKey: p.private_key,
    addresses: p.addresses,
    mtu: p.mtu,
    publicKey: p.public_key,
    presharedKey: p.preshared_key,
    endpointHost: p.endpoint_host,
    endpointPort: p.endpoint_port,
    keepalive: p.keepalive,
    dns: p.dns,
    disguise: p.disguise ?? {},
  };
}

function toWire(p: VpnProfile): z.input<typeof profileSchema> {
  return {
    id: p.id,
    name: p.name,
    private_key: p.privateKey,
    addresses: p.addresses,
    mtu: p.mtu,
    public_key: p.publicKey,
    preshared_key: p.presharedKey,
    endpoint_host: p.endpointHost,
    endpoint_port: p.endpointPort,
    keepalive: p.keepalive,
    dns: p.dns,
    disguise: { ...p.disguise },
  };
}

function fromReply(r: z.output<typeof storeSchema>): ProfileStore {
  return {
    active: r.active ?? undefined,
    profiles: (r.profiles ?? []).map(fromWire),
  };
}

/** Throw on a failed read: an empty list would trigger migration and overwrite the real profiles. */
export async function loadProfiles(): Promise<ProfileStore> {
  const r = await call('milkflint.vpn', 'profiles', {}, storeSchema);
  if (r.error !== undefined || r.profiles === undefined) throw new Error('Couldn’t read VPN profiles.');
  return fromReply(r);
}

/** Persist the whole store (after migrate / rename / activate / sync). */
export async function saveProfiles(store: ProfileStore): Promise<ProfileStore> {
  const r = await call(
    'milkflint.vpn',
    'set_profiles',
    {
      // rpcd refuses the whole call for a null where it expects a string
      active: store.active ?? '',
      profiles: store.profiles.map(toWire),
    },
    storeSchema,
  );
  if (r.error !== undefined) throw new Error(`Couldn’t save VPN profiles (${r.error}).`);
  if (r.profiles === undefined) throw new Error('Couldn’t save VPN profiles.');
  return fromReply(r);
}

/**
 * Ensure an existing single tunnel becomes the first profile when the store
 * is still empty, then persist.
 */
export async function ensureMigrated(form: ProfileFields): Promise<ProfileStore> {
  const loaded = await loadProfiles();
  const migrated = migrateFromConfig(loaded, form);
  if (migrated.profiles.length === loaded.profiles.length) return loaded;
  return saveProfiles(migrated);
}

// A profile-only edit must not copy unrelated live changes into the profile.
// Undefined also covers the emergency switch-off after a failed read.
export function profileWriter(
  saved: ProfileStore | undefined,
  draft: ProfileStore | undefined,
  changedForm?: ProfileFields,
): (() => Promise<ProfileStore>) | undefined {
  if (saved === undefined || draft === undefined) return undefined;
  const next = changedForm === undefined ? draft : syncActiveProfile(draft, changedForm);
  return JSON.stringify(next) === JSON.stringify(saved) ? undefined : () => saveProfiles(next);
}
