// The DNS page's "catch devices with their own DNS": a port forward (fw4
// redirect) that sends DNS from a zone's devices to the router, whatever
// server they asked. fw4 takes one source zone per redirect, so there's one
// for the home network and one for each guest network's zone and the
// Remote access zone. The home network's is the switch: while it's on, the
// DNS page makes one for every such zone there is, the Guest Wi-Fi and
// Remote access pages make one for a zone they set up, and their Remove
// takes it out with the rest of the zone. Those zones' own rules already let
// DNS through to the router.
import { bool, type Change, list, type Section, str } from '@/lib/api/uci';
import { usesOwnDns } from './device-dns';
import { SERVER } from '../remote-access/sections';
import { defaultGuestLabel, GUEST_IDS, type GuestId, isGuestNetwork } from '../wifi-guest/guest';

/** The home network's (its old name, kept so the switch reads what's there). */
export const INTERCEPT = 'milkflint_dns_intercept';

export type InterceptZone = 'lan' | GuestId | typeof SERVER | `vlan${number}`;

/** True for any zone name managed by DNS intercept (lan, guest*, wg_in, or custom vlan<ID>). */
export function isInterceptZone(name: string | undefined): name is InterceptZone {
  if (name === undefined) return false;
  return name === 'lan' || isGuestNetwork(name) || name === SERVER || /^vlan\d{1,4}$/.test(name);
}

/** milkflint_dns_intercept, milkflint_dns_intercept_guest2, milkflint_dns_intercept_vlan44… */
export function interceptSection(zone: InterceptZone): string {
  return zone === 'lan' ? INTERCEPT : `${INTERCEPT}_${zone}`;
}

/** What the DNS page calls a zone: the home network, Guest network 2, Remote access, VLAN 44. */
export function interceptPlace(zone: InterceptZone): string {
  if (zone === 'lan') return 'the home network';
  if (zone === SERVER) return 'Remote access';
  if (/^vlan\d{1,4}$/.test(zone)) return `VLAN ${zone.slice(4)}`;
  return isGuestNetwork(zone) ? defaultGuestLabel(zone) : zone;
}

const zones: readonly InterceptZone[] = ['lan', ...GUEST_IDS, SERVER];
export const INTERCEPT_SECTIONS: readonly string[] = zones.map(interceptSection);

function knownZones(firewall: readonly Section[]): InterceptZone[] {
  const result = new Set(zones);
  for (const section of firewall) {
    const name =
      section['.type'] === 'zone'
        ? str(section, 'name')
        : section['.name'].startsWith(INTERCEPT + '_')
          ? section['.name'].slice(INTERCEPT.length + 1)
          : undefined;
    if (isInterceptZone(name)) result.add(name);
  }
  return [...result];
}

export function isInterceptSection(name: string): boolean {
  return name === INTERCEPT || (name.startsWith(INTERCEPT + '_') && isInterceptZone(name.slice(INTERCEPT.length + 1)));
}

export function activeDnsZones(firewall: readonly Section[]): InterceptZone[] {
  return knownZones(firewall).filter((zone) =>
    firewall.some((s) => s['.type'] === 'zone' && str(s, 'name') === zone && bool(s, 'enabled', true)),
  );
}

// Check the actual DHCP pools each time. A VLAN can change its DNS
// server while the content filtering page is open.
export function customDnsZones(
  firewall: readonly Section[],
  dhcp: readonly Section[],
  network: readonly Section[],
): InterceptZone[] {
  return activeDnsZones(firewall).filter((zone) => {
    const section = firewall.find((s) => s['.type'] === 'zone' && str(s, 'name') === zone);
    const members = list(section, 'network');
    return (members.length > 0 ? members : [zone]).some((id) => {
      const pools = dhcp.filter((d) => d['.type'] === 'dhcp' && (str(d, 'interface') ?? d['.name']) === id);
      const iface = network.find((n) => n['.name'] === id);
      return pools.some((pool) => usesOwnDns(pool, list(iface, 'ipaddr')[0]?.split('/')[0]));
    });
  });
}

export function isDnsRedirect(s: Section, zone: InterceptZone): boolean {
  const protocols = list(s, 'proto');
  return (
    s['.type'] === 'redirect' &&
    str(s, 'src') === zone &&
    str(s, 'src_dport') === '53' &&
    str(s, 'target') === 'DNAT' &&
    protocols.includes('tcp') &&
    protocols.includes('udp') &&
    (s['family'] ?? 'any') === 'any' &&
    ['dest', 'ipset', 'mark', 'src_ipset', 'dest_ip', 'src_ip', 'src_mac', 'src_port', 'src_dip'].every(
      (key) => s[key] === undefined,
    ) &&
    (s['dest_port'] ?? '53') === '53'
  );
}

export interface InterceptRule {
  section: string;
  enabled: boolean;
  conflict?: string;
}

// A rule edited outside LinkWRT can still have the original name.
export function interceptRule(firewall: readonly Section[], zone: InterceptZone): InterceptRule | undefined {
  const section = interceptSection(zone);
  const rule = firewall.find((s) => s['.name'] === section);
  if (rule === undefined) return undefined;
  if (!isDnsRedirect(rule, zone)) {
    return {
      section,
      enabled: false,
      conflict: `Check firewall rule ${section}. It does not redirect all DNS requests on port 53 from ${zone} to the router.`,
    };
  }
  return { section, enabled: bool(rule, 'enabled', true) };
}

export function readIntercepts(firewall: readonly Section[]): InterceptRule[] {
  return knownZones(firewall).flatMap((zone) => interceptRule(firewall, zone) ?? []);
}

export function canManageIntercepts(active: readonly InterceptZone[], rules: readonly InterceptRule[]): boolean {
  return active.includes('lan') && !rules.some((s) => s.section === INTERCEPT && s.conflict !== undefined);
}

export function interceptOn(firewall: readonly Section[]): boolean {
  return interceptRule(firewall, 'lan')?.enabled === true;
}

export function addIntercept(zone: InterceptZone): Change {
  // Intercept DNS (MilkFlint), Intercept DNS Guest2 (MilkFlint), Intercept DNS Remote access (MilkFlint), Intercept DNS VLAN 44 (MilkFlint)…
  const which =
    zone === 'lan'
      ? ''
      : zone === SERVER
        ? ' Remote access'
        : /^vlan\d{1,4}$/.test(zone)
          ? ` VLAN ${zone.slice(4)}`
          : ` ${zone.charAt(0).toUpperCase()}${zone.slice(1)}`;
  return {
    op: 'add',
    config: 'firewall',
    type: 'redirect',
    name: interceptSection(zone),
    values: {
      name: `Intercept DNS${which} (MilkFlint)`,
      src: zone,
      src_dport: '53',
      proto: 'tcp udp',
      target: 'DNAT',
      family: 'any',
    },
  };
}
