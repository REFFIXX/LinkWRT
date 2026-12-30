import { tr } from '@/lib/i18n';
// The services of Dynamic DNS: OpenWrt's ddns settings to the form and back. Plain functions, so ui/tests can run them.
import { z } from 'zod';
import type { Change } from '@/lib/api/uci';

export const servicesReply = z.object({
  services: z.array(z.record(z.string(), z.union([z.string(), z.boolean(), z.number(), z.array(z.string())]))),
  /** the program that tells the provider the address */
  installed: z.boolean().default(true),
});
export type Loaded = z.output<typeof servicesReply>;
export type Service = Loaded['services'][number];

/** Their names in ddns-scripts. The v4 of Cloudflare is the version of its API: it does IPv4 and IPv6. */
const KNOWN = ['cloudflare.com-v4', 'duckdns.org', 'no-ip.com', 'ovh.com', 'dynv6.com', 'dyndns.org'] as const;
export type Provider = (typeof KNOWN)[number] | 'custom';
/** What this page wrote for Cloudflare and IPv6 up to 3.2.13. There is no such provider. */
const NOT_THERE = 'cloudflare.com-v6';

export interface ServiceForm {
  name: string;
  provider: Provider;
  providerId: string;
  domain: string;
  username: string;
  password: string;
  passwordSet: boolean;
  clearPassword: boolean;
  interface: string;
  ipv6: boolean;
  enabled: boolean;
  detect: 'network' | 'web';
  checkMinutes: string;
  forceHours: string;
}

export const blank: ServiceForm = {
  name: 'myddns',
  provider: 'cloudflare.com-v4',
  providerId: '',
  domain: '',
  username: '',
  password: '',
  passwordSet: false,
  clearPassword: false,
  interface: 'wan',
  ipv6: false,
  enabled: false,
  detect: 'network',
  checkMinutes: '10',
  forceHours: '72',
};

export function value(s: Service, key: string, fallback = ''): string {
  const v = s[key];
  return typeof v === 'string' ? v : fallback;
}

export function readForm(s: Service): ServiceForm {
  const saved = value(s, 'service_name', blank.provider);
  const provider = saved === NOT_THERE ? 'cloudflare.com-v4' : saved;
  const known = KNOWN.find((p) => p === provider);
  return {
    ...blank,
    name: value(s, '.name', 'myddns'),
    provider: known ?? 'custom',
    providerId: known === undefined ? provider : '',
    domain: value(s, 'domain'),
    username: value(s, 'username'),
    passwordSet: s['password_set'] === true,
    interface: value(s, 'interface', 'wan'),
    ipv6: value(s, 'use_ipv6') === '1',
    enabled: value(s, 'enabled') === '1',
    detect: value(s, 'ip_source', 'network') === 'web' ? 'web' : 'network',
    checkMinutes: value(s, 'check_interval', '10'),
    forceHours: value(s, 'force_interval', '72'),
  };
}

export function changes(f: ServiceForm, existing: boolean): Change[] {
  const name = f.name.trim();
  const values: Record<string, string> = {
    enabled: f.enabled ? '1' : '0',
    service_name: f.provider === 'custom' ? f.providerId.trim() : f.provider,
    domain: f.domain.trim(),
    lookup_host: f.domain.trim().replace(/^@/, '').replace('@', '.'),
    interface: f.ipv6 ? 'wan6' : f.interface,
    use_ipv6: f.ipv6 ? '1' : '0',
    ip_source: f.detect,
    ip_network: f.ipv6 ? 'wan6' : f.interface,
    use_https: '1',
    use_syslog: '2',
    use_logfile: '1',
    check_interval: f.checkMinutes,
    check_unit: 'minutes',
    force_interval: f.forceHours,
    force_unit: 'hours',
    retry_interval: '60',
    retry_unit: 'seconds',
  };
  values['username'] = f.username.trim();
  if (f.password !== '') values['password'] = f.password;
  else if (f.clearPassword) values['password'] = '';
  return [
    existing
      ? { op: 'set', config: 'ddns', section: name, values }
      : { op: 'add', config: 'ddns', type: 'service', name, values },
  ];
}

export function valid(f: ServiceForm, existing: boolean, duplicate: boolean): string | undefined {
  if (!/^[A-Za-z0-9_]{1,24}$/.test(f.name.trim())) return 'Use 1–24 letters, numbers, or underscores for the service name.';
  if (!existing && ['global', 'globals'].includes(f.name.trim())) return tr('Choose a name other than global.');
  if (!existing && duplicate) return 'That service name is already in use. Choose another name.';
  if (f.provider === 'custom' && !/^[a-z0-9.-]+$/.test(f.providerId.trim()))
    return 'Enter the installed provider ID using letters, numbers, dots, or hyphens.';
  if (f.domain.trim() === '' || !f.domain.includes('.')) return 'Enter the hostname you registered with your provider.';
  if (f.enabled && f.password.trim() === '' && (!f.passwordSet || f.clearPassword))
    return 'Add a provider token or password before enabling automatic updates.';
  if (f.enabled && f.provider !== 'duckdns.org' && f.username.trim() === '')
    return 'Enter the username or authorization value required by this provider.';
  if (!/^[0-9]+$/.test(f.checkMinutes) || Number(f.checkMinutes) < 5 || Number(f.checkMinutes) > 1440)
    return 'Check interval must be 5 to 1440 minutes.';
  if (!/^[0-9]+$/.test(f.forceHours) || Number(f.forceHours) < 1 || Number(f.forceHours) > 8760)
    return 'Refresh interval must be 1 to 8760 hours.';
  return undefined;
}
