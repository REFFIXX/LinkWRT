// Remote access as the page edits it, and the sections that make it. The
// server is OpenWrt's own WireGuard interface (wg_in) with a peer for each
// device, in a firewall zone of its own; everything is read back from those
// sections, so a change made in LuCI shows here. Its devices get DNS from
// the router, and, as set, the internet through home, the home network, the
// router's settings and each other. Off keeps every part (LuCI shows them
// turned off) and closes the port; Remove deletes them.
import { type Disguise, DISGUISE_FIELDS, disguiseConf, disguiseError, isDisguised } from '@/lib/api/amneziawg';
import { intToIp, ipToInt } from '@/lib/api/network';
import { type Owned, reconcile, type Wanted } from '@/lib/api/owned';
import { bool, type Section } from '@/lib/api/uci';
import { formatConf, isKey, joinEndpoint } from '@/lib/api/wireguard';
import { splitAddresses } from '../dns/device-dns';
import { addIntercept, interceptSection } from '../dns/intercept';
import { overlaps } from '../wifi-guest/model';
import { AWG_PEER_TYPE, PEER_DNS, PEER_TYPE, SERVER, SERVER_FIREWALL, SERVER_META } from './sections';

export const DEFAULT_PORT = '51820';
/** A new tunnel's network: the router is x.y.z.1, its devices .2 to .254. */
export const PREFIX = 24;
/** How often a device's app says hello while it's quiet, so mobile networks keep its way in open. */
export const KEEPALIVE = 25;

export interface PeerForm {
  /** its section in /etc/config/network (named when this page made it, cfg… when LuCI did) */
  section: string;
  name: string;
  /** its address in the tunnel */
  ip: string;
  /** more of its allowed IPs, set in LuCI (a network behind it, say): kept as they are */
  otherIps: string[];
  enabled: boolean;
  publicKey: string;
  /** kept on the router for its QR code, as LuCI does; '' for one set up elsewhere with only its public key */
  privateKey: string;
  presharedKey: string;
  /** its own DNS servers, as typed; '' for the ones of all devices */
  dns: string;
}

export interface ServerForm {
  enabled: boolean;
  /** the router's address in the tunnel */
  address: string;
  /** its network's size: 24 here, kept as it is for one set up in LuCI */
  prefix: number;
  /** more addresses set in LuCI (an IPv6 one, say): kept as they are */
  extraAddresses: string[];
  port: string;
  /** what devices connect to: a hostname or address, '' for the internet port's own address */
  endpoint: string;
  /** the devices' DNS servers, as typed; '' for the one at home (see dnsOf) */
  dns: string;
  /** AmneziaWG's fields; empty for plain WireGuard */
  disguise: Disguise;
  /** a forwarding to the internet */
  internet: boolean;
  /** a forwarding to the home network */
  lan: boolean;
  /** the zone's input policy: the router's settings pages, SSH and the rest */
  admin: boolean;
  /** the zone's forward policy: devices reach each other */
  between: boolean;
  /** '' until it's first turned on: the router makes one then */
  privateKey: string;
  peers: PeerForm[];
}

export interface Range {
  ip: number;
  prefix: number;
}

export interface Wan {
  ipv4: string | undefined;
  ipv6: string | undefined;
  /** its gateway: the upstream router, or the provider's */
  gateway: string | undefined;
  /** how it gets its address: 'static' is a fixed one; DHCP and PPPoE addresses can change */
  proto?: string | undefined;
}

export interface ServerData {
  /** WireGuard is in the image (and the VPN pages' plugin) */
  installed: boolean;
  /** the firmware has AmneziaWG too */
  amneziawg: boolean;
  /** network.wg_in exists */
  exists: boolean;
  form: ServerForm;
  /** the server's public key, which devices' configs carry */
  publicKey: string | undefined;
  present: { network: Section[]; firewall: Section[]; milkflint: Section[] };
  wanZone: string;
  lanZone: string;
  lan: Range | undefined;
  /** IPv4 DNS servers the DHCP server gives the devices at home; empty for the router */
  homeDns: string[];
  /** other networks' addresses, so the tunnel isn't put on one */
  taken: (Range & { name: string })[];
  wan: Wan;
  /** the DNS page catches devices that use their own DNS: the zone gets its redirect too */
  dnsIntercept: boolean;
  /** UDP ports something else on the router listens on */
  portsInUse: number[];
  /** port forwards from the internet, so the server's port isn't one of them */
  forwards: { name: string; port: string }[];
}

export type Errors = Partial<Record<string, string>>;

// ---- addresses ----

function isPrivate(ip: number): boolean {
  const a = Math.floor(ip / 2 ** 24);
  const b = Math.floor(ip / 2 ** 16) % 256;
  return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
}

function networkOf(ip: number, prefix: number): number {
  const size = 2 ** (32 - prefix);
  return Math.floor(ip / size) * size;
}

function lastOf(ip: number, prefix: number): number {
  return networkOf(ip, prefix) + 2 ** (32 - prefix) - 1;
}

/** "10.42.17.0/24" for a router address of 10.42.17.1. */
export function subnetOf(address: string, prefix: number): string {
  const ip = ipToInt(address);
  return ip === undefined ? '' : `${intToIp(networkOf(ip, prefix))}/${String(prefix)}`;
}

function clashes(ip: number, prefix: number, d: ServerData): string | undefined {
  if (d.lan !== undefined && overlaps(ip, prefix, d.lan.ip, d.lan.prefix)) return 'your home network';
  return d.taken.find((t) => overlaps(ip, prefix, t.ip, t.prefix))?.name;
}

/**
 * A /24 in 10.0.0.0/8 nothing here uses, picked at random so it's unlikely
 * to be the network a phone is on (a café's, an office's): the router's
 * address in it.
 */
export function freeAddress(d: ServerData): string {
  const rnd = new Uint8Array(2);
  for (let i = 0; i < 200; i++) {
    crypto.getRandomValues(rnd);
    const a = 16 + ((rnd[0] ?? 0) % 230);
    const ip = ((10 * 256 + a) * 256 + (rnd[1] ?? 0)) * 256 + 1;
    if (clashes(ip, PREFIX, d) === undefined) return intToIp(ip);
  }
  return '10.77.0.1';
}

/** The next address for a new device: .2 up, skipping the router's and the others'. */
export function nextPeerIp(f: ServerForm): string | undefined {
  const ip = ipToInt(f.address);
  if (ip === undefined) return undefined;
  const base = networkOf(ip, f.prefix);
  const used = new Set([ip, ...f.peers.map((p) => ipToInt(p.ip) ?? -1)]);
  for (let n = base + 1; n < lastOf(ip, f.prefix); n++) if (!used.has(n)) return intToIp(n);
  return undefined;
}

/** wg_in_device1, wg_in_device2…: a name no section has. */
export function newPeerSection(f: ServerForm, d: ServerData): string {
  const names = new Set([...f.peers.map((p) => p.section), ...d.present.network.map((s) => s['.name'])]);
  for (let n = 1; ; n++) if (!names.has(`${SERVER}_device${String(n)}`)) return `${SERVER}_device${String(n)}`;
}

/** Peers keep their host numbers when the tunnel moves to another /24. */
export function moveTo(f: ServerForm, address: string): ServerForm {
  const from = ipToInt(f.address);
  const to = ipToInt(address);
  if (from === undefined || to === undefined) return { ...f, address };
  const peers = f.peers.map((p) => {
    const ip = ipToInt(p.ip);
    return ip === undefined ? p : { ...p, ip: intToIp(networkOf(to, f.prefix) + (ip - networkOf(ip, f.prefix))) };
  });
  return { ...f, address, peers };
}

export type Reach = 'public' | 'private' | 'shared' | 'none';

/**
 * How the internet reaches this router: its own public address; a private
 * one, behind another router, which needs a port forward there; a
 * provider's shared one (100.64.0.0/10, CGNAT), which nothing outside can
 * start a connection to.
 */
export function reachOf(wan: Wan): Reach {
  const ip = wan.ipv4 === undefined ? undefined : ipToInt(wan.ipv4);
  if (ip === undefined) return 'none';
  if (isPrivate(ip)) return 'private';
  if (Math.floor(ip / 2 ** 22) === (100 * 256 + 64) / 64) return 'shared';
  return 'public';
}

// ---- DNS and the disguise ----

const inRange = (ip: number, r: Range | undefined): boolean => r !== undefined && overlaps(ip, 32, r.ip, r.prefix);

/** The home network's DNS servers, when devices of the tunnel can reach every one of them. */
function homeDnsOf(f: ServerForm, d: ServerData): string[] {
  const ok = d.homeDns.every((s) => {
    const ip = ipToInt(s);
    if (ip === undefined) return false;
    if (ip === d.lan?.ip) return true;
    return inRange(ip, d.lan) ? f.lan : !isPrivate(ip) && f.internet;
  });
  // the router itself answers at its address in the tunnel
  return ok ? d.homeDns.map((s) => (ipToInt(s) === d.lan?.ip ? f.address : s)) : [];
}

/** The DNS servers of a device's config: its own, else those set for all, else those of home, else the router. */
export function dnsOf(f: ServerForm, d: ServerData, p?: PeerForm): string[] {
  for (const typed of [p?.dns ?? '', f.dns]) {
    const servers = splitAddresses(typed);
    if (servers.length > 0) return servers;
  }
  const home = homeDnsOf(f, d);
  return home.length > 0 ? home : [f.address];
}

/** Some device is told to use another DNS server than the router. */
export function usesOtherDns(f: ServerForm, d: ServerData): boolean {
  const router = [f.address, d.lan === undefined ? '' : intToIp(d.lan.ip)];
  return [undefined, ...f.peers].some((p) => dnsOf(f, d, p).some((s) => !router.includes(s)));
}

function dnsError(typed: string, f: ServerForm, d: ServerData): string | undefined {
  const servers = splitAddresses(typed);
  if (servers.length === 0) return undefined;
  if (servers.some((s) => ipToInt(s) === undefined && !isIpv6(s))) return 'Enter one or more IP addresses, separated by commas.';
  // the config gives a device an IPv4 address in the tunnel, and no IPv6 one
  if (servers.every((s) => ipToInt(s) === undefined))
    return 'Add an IPv4 DNS server. VPN clients only have IPv4 addresses in the tunnel.';
  const atHome = servers.find((s) => {
    const ip = ipToInt(s);
    return ip !== undefined && ip !== d.lan?.ip && inRange(ip, d.lan);
  });
  if (atHome !== undefined && !f.lan) return `Enable LAN access so VPN clients can reach the DNS server at ${atHome}.`;
  return undefined;
}

/** The fields of the disguise that can be changed here; others, set in LuCI, are kept. */
export const DISGUISE_EDIT = DISGUISE_FIELDS.filter((x) => /^(Jc|Jmin|Jmax|S[12]|H[1-4])$/.test(x.name));

/** Values for a new disguise. The packets of two servers don't look alike, so every router makes its own. */
export function newDisguise(): Disguise {
  const rnd = new Uint32Array(1);
  const pick = (lo: number, hi: number): number => {
    crypto.getRandomValues(rnd);
    return lo + ((rnd[0] ?? 0) % (hi - lo + 1));
  };
  const s1 = pick(15, 150);
  let s2 = pick(15, 150);
  // or the two kinds of handshake packet have one length
  while (s1 + 56 === s2) s2 = pick(15, 150);
  // 1 to 4 are WireGuard's own
  const h = new Set<number>();
  while (h.size < 4) h.add(pick(5, 2147483647));
  const [h1, h2, h3, h4] = [...h];
  const values = { jc: pick(4, 8), jmin: 40, jmax: 70, s1, s2, h1, h2, h3, h4 };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [`awg_${k}`, String(v)]));
}

/** Why the disguise can't be used, in plain words. */
function serverDisguiseError(f: ServerForm, d: ServerData): string | undefined {
  if (!isDisguised(f.disguise)) return undefined;
  if (!d.amneziawg) return 'This firmware does not support AmneziaWG. Turn off obfuscation to use WireGuard.';
  const wrong = disguiseError(f.disguise);
  if (wrong !== undefined) return wrong.replace(/^Its /, '');
  const n = (option: string): number => Number(f.disguise[`awg_${option}`] ?? 0);
  // a packet stays under the 1280 bytes that every network takes
  if (n('jmax') > 1280) return 'Jmax must be 1280 or less.';
  if (n('s1') > 1132 || n('s2') > 1132) return 'S1 and S2 must each be 1132 or less.';
  if (n('s1') + 56 === n('s2')) return 'S2 cannot equal S1 + 56. The handshake packets must have different lengths.';
  return undefined;
}

// ---- checks ----

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

function isIpv6(v: string): boolean {
  return v.includes(':') && /^[0-9a-f:.]+$/i.test(v);
}

/** Whether fw4's port spec ("51820", "8000-8100", "80 443") covers `port`. */
function covers(spec: string, port: number): boolean {
  return spec.split(/\s+/).some((part) => {
    const [lo = '', hi] = part.split(/[-:]/);
    return hi === undefined ? Number(lo) === port : port >= Number(lo) && port <= Number(hi);
  });
}

/** A device's name, or its address for one set up in LuCI without a name. */
export function peerLabel(p: PeerForm): string {
  const name = p.name.trim();
  return name !== '' ? name : `Device ${p.ip}`;
}

export function validate(f: ServerForm, d: ServerData): Errors {
  const e: Errors = {};
  const port = Number(f.port);
  if (!/^\d+$/.test(f.port) || port < 1 || port > 65535) e['port'] = 'Enter a UDP port from 1 to 65535.';
  else if (d.portsInUse.includes(port)) e['port'] = 'This UDP port is already in use on the router.';
  else {
    const fwd = d.forwards.find((x) => covers(x.port, port));
    if (fwd !== undefined) e['port'] = `This UDP port is already assigned to the port forward “${fwd.name}”.`;
  }
  const ip = ipToInt(f.address);
  if (ip === undefined) e['address'] = 'Enter an IPv4 address, such as 10.42.17.1.';
  else if (!isPrivate(ip)) e['address'] = 'Use a private IPv4 address in 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16.';
  else if (ip === networkOf(ip, f.prefix) || ip === lastOf(ip, f.prefix))
    e['address'] = `Choose a host address in the /${String(f.prefix)} subnet. The network and broadcast addresses are reserved.`;
  else {
    const c = clashes(ip, f.prefix, d);
    if (c !== undefined)
      e['address'] = `This subnet overlaps ${c === 'your home network' ? c : `the ${c} network`}. Choose a different subnet.`;
  }
  const endpoint = f.endpoint.trim();
  if (endpoint !== '' && ipToInt(endpoint) === undefined && !isIpv6(endpoint) && !HOSTNAME.test(endpoint))
    e['endpoint'] = 'Enter a hostname (such as home.example.com) or an IP address.';
  const dns = dnsError(f.dns, f, d);
  if (dns !== undefined) e['dns'] = dns;
  const disguise = serverDisguiseError(f, d);
  if (disguise !== undefined) e['disguise'] = disguise;
  const names = new Set<string>();
  const ips = new Set<number>();
  for (const p of f.peers) {
    const at = `peer-${p.section}`;
    const name = p.name.trim().toLowerCase();
    if (name !== '' && names.has(name)) e[`${at}-name`] = 'Another device has this name.';
    names.add(name);
    const pip = ipToInt(p.ip);
    if (
      pip === undefined ||
      ip === undefined ||
      networkOf(pip, f.prefix) !== networkOf(ip, f.prefix) ||
      pip === ip ||
      pip === networkOf(ip, f.prefix) ||
      pip === lastOf(ip, f.prefix)
    ) {
      e[`${at}-ip`] = 'Enter an IP address in the tunnel subnet.';
    } else if (ips.has(pip)) e[`${at}-ip`] = 'Another device has this address.';
    if (pip !== undefined) ips.add(pip);
    if (!isKey(p.publicKey)) e[`${at}-key`] = 'This device has an invalid WireGuard public key.';
    if (p.presharedKey !== '' && !isKey(p.presharedKey))
      e[`${at}-psk`] = 'Enter a valid WireGuard preshared key or leave this field blank.';
    const own = dnsError(p.dns, f, d);
    if (own !== undefined) e[`${at}-dns`] = own;
  }
  return e;
}

// ---- the sections ----

/** What was typed as uci keeps it: an empty list is no option at all. */
const typedList = (typed: string): string[] | undefined => {
  const servers = splitAddresses(typed);
  return servers.length > 0 ? servers : undefined;
};

const isPeer = (s: Section): boolean => s['.type'] === PEER_TYPE || s['.type'] === AWG_PEER_TYPE;

/**
 * Each device's section name. A section can't change its type, so with the
 * disguise turned on or off a device moves to a new section.
 */
function peerNames(f: ServerForm, d: ServerData, type: string): Map<string, string> {
  const there = new Map(d.present.network.map((s) => [s['.name'], s['.type']]));
  const taken = new Set([...there.keys(), ...f.peers.map((p) => p.section)]);
  const names = new Map<string, string>();
  for (const p of f.peers) {
    let name = p.section;
    const now = there.get(name);
    if (now !== undefined && now !== type) {
      let n = 1;
      while (taken.has(`${SERVER}_device${String(n)}`)) n++;
      name = `${SERVER}_device${String(n)}`;
      taken.add(name);
    }
    names.set(p.section, name);
  }
  return names;
}

function owned(d: ServerData): Owned[] {
  return [
    { config: 'network', name: SERVER },
    ...d.present.network.filter(isPeer).map((s) => ({ config: 'network', name: s['.name'] })),
    ...SERVER_FIREWALL.map((name) => ({ config: 'firewall', name })),
    { config: 'firewall', name: interceptSection(SERVER) },
    { config: 'milkflint', name: SERVER_META },
  ];
}

/** Every section the settings need, as they need it. */
export function wanted(f: ServerForm, d: ServerData): Wanted[] {
  const on = f.enabled;
  // fw4's default is on: unset rather than '1', as LuCI does
  const enabled = on ? undefined : '0';
  const disguised = isDisguised(f.disguise);
  const peerType = disguised ? AWG_PEER_TYPE : PEER_TYPE;
  const names = peerNames(f, d, peerType);
  const w: Wanted[] = [
    {
      config: 'network',
      type: 'interface',
      name: SERVER,
      values: {
        proto: disguised ? 'amneziawg' : 'wireguard',
        private_key: f.privateKey,
        listen_port: f.port,
        addresses: [`${f.address}/${String(f.prefix)}`, ...f.extraAddresses],
        disabled: on ? undefined : '1',
        ...Object.fromEntries(DISGUISE_FIELDS.map((x) => [x.option, f.disguise[x.option]])),
      },
    },
    ...f.peers.map((p): Wanted => ({
      config: 'network',
      type: peerType,
      name: names.get(p.section) ?? p.section,
      values: {
        description: p.name.trim() === '' ? undefined : p.name.trim(),
        public_key: p.publicKey,
        private_key: p.privateKey === '' ? undefined : p.privateKey,
        preshared_key: p.presharedKey === '' ? undefined : p.presharedKey,
        allowed_ips: [`${p.ip}/32`, ...p.otherIps],
        disabled: p.enabled ? undefined : '1',
        [PEER_DNS]: typedList(p.dns),
      },
    })),
    {
      config: 'firewall',
      type: 'zone',
      name: SERVER,
      values: {
        name: SERVER,
        network: [SERVER],
        input: f.admin ? 'ACCEPT' : 'REJECT',
        output: 'ACCEPT',
        forward: f.between ? 'ACCEPT' : 'REJECT',
        mtu_fix: '1',
        enabled,
      },
    },
    {
      config: 'firewall',
      type: 'rule',
      name: `${SERVER}_port`,
      values: {
        name: 'Allow-WireGuard-Remote-Access',
        src: d.wanZone,
        proto: 'udp',
        dest_port: f.port,
        target: 'ACCEPT',
        enabled,
      },
    },
    {
      config: 'firewall',
      type: 'rule',
      name: `${SERVER}_dns`,
      values: { name: 'Allow-DNS-Remote-Access', src: SERVER, proto: ['tcp', 'udp'], dest_port: '53', target: 'ACCEPT', enabled },
    },
  ];
  if (f.internet)
    w.push({ config: 'firewall', type: 'forwarding', name: `${SERVER}_wan`, values: { src: SERVER, dest: d.wanZone, enabled } });
  if (f.lan)
    w.push({ config: 'firewall', type: 'forwarding', name: `${SERVER}_lan`, values: { src: SERVER, dest: d.lanZone, enabled } });
  // the DNS page's: devices that ask another DNS server get the router's answer, as at home
  if (d.dnsIntercept) {
    const add = addIntercept(SERVER);
    // turned off by a person under Port Forwards, while the server was on: it stays off
    const now = d.present.firewall.find((s) => s['.name'] === interceptSection(SERVER));
    const leftOff = d.form.enabled && now !== undefined && !bool(now, 'enabled', true);
    if (add.op === 'add')
      w.push({
        config: 'firewall',
        type: add.type,
        name: interceptSection(SERVER),
        values: { ...add.values, enabled: leftOff ? '0' : enabled },
      });
  }
  const endpoint = f.endpoint.trim();
  if (endpoint !== '' || typedList(f.dns) !== undefined)
    w.push({ config: 'milkflint', type: 'remote_access', name: SERVER_META, values: { endpoint, dns: typedList(f.dns) } });
  return w;
}

export function toChanges(f: ServerForm, d: ServerData): ReturnType<typeof reconcile> {
  return reconcile(wanted(f, d), owned(d), d.present);
}

/** Everything remote access is made of, for Remove. */
export function removal(d: ServerData): ReturnType<typeof reconcile> {
  return reconcile([], owned(d), d.present);
}

/** What saving now would change although the settings didn't: someone edited its sections elsewhere. */
export function drift(d: ServerData): ReturnType<typeof reconcile> {
  return d.exists ? toChanges(d.form, d) : [];
}

// ---- in words ----

export interface Line {
  ok: boolean;
  text: string;
}

/** What the settings set up, one line per part, for "What this sets up". */
export function describe(f: ServerForm, d: ServerData): Line[] {
  if (!f.enabled) return [{ ok: false, text: 'The WireGuard server is off. Its UDP port is closed.' }];
  const dns = dnsOf(f, d);
  return [
    {
      ok: true,
      text: `The firewall allows incoming WireGuard connections on UDP port ${f.port}. Only devices with a valid key can connect.`,
    },
    {
      ok: f.internet,
      text: f.internet
        ? 'Clients can use your home internet connection over the VPN.'
        : 'Clients can’t use your home internet connection over the VPN.',
    },
    ...(isDisguised(f.disguise) ? [{ ok: true, text: 'AmneziaWG obfuscation is enabled. Clients need the AmneziaWG app.' }] : []),
    { ok: f.lan, text: f.lan ? 'Devices can reach your home network.' : 'Devices can’t reach your home network.' },
    {
      ok: f.admin,
      text: f.admin
        ? 'VPN clients can access the router’s web interface and SSH.'
        : 'VPN clients cannot access the router’s web interface or SSH.',
    },
    { ok: f.between, text: f.between ? 'Devices can reach each other.' : 'Devices can’t reach each other.' },
    {
      ok: true,
      text: !dns.includes(f.address)
        ? `VPN clients use ${dns.join(' and ')} for DNS.`
        : d.dnsIntercept
          ? 'The router handles DNS requests from VPN clients, even if they specify a different DNS server.'
          : 'VPN clients use the router’s DNS settings.',
    },
  ];
}

/** What a save did, compared with before, in the past tense. */
export function summary(before: ServerForm | undefined, after: ServerForm): string[] {
  const out: string[] = [];
  if (after.enabled && before?.enabled !== true)
    out.push(`Opened UDP port ${after.port} on the router for incoming VPN connections.`);
  if (before?.enabled === true && !after.enabled)
    out.push(`Closed UDP port ${before.port}. Enable the server to accept connections again.`);
  if (before?.enabled === true && after.enabled && before.port !== after.port) {
    out.push(`Changed the UDP port from ${before.port} to ${after.port}. Import the updated profile on each device.`);
  }
  if (before !== undefined && before.address !== after.address && before.peers.length > 0) {
    out.push(
      `Changed the tunnel address to ${subnetOf(after.address, after.prefix)}. Import the updated profile on each device.`,
    );
  }
  const turned = before !== undefined && isDisguised(before.disguise) !== isDisguised(after.disguise);
  if (turned || (before === undefined && isDisguised(after.disguise)))
    out.push(
      isDisguised(after.disguise)
        ? 'Obfuscation enabled. Import the updated profile in the AmneziaWG app on each device.'
        : 'Obfuscation disabled. Import the updated profile in the WireGuard app on each device.',
    );
  else if (before !== undefined && JSON.stringify(disguiseConf(before.disguise)) !== JSON.stringify(disguiseConf(after.disguise)))
    out.push('Obfuscation settings changed. Import the updated profile on each device.');
  if (before !== undefined && before.dns !== after.dns && after.peers.length > 0)
    out.push('DNS settings changed. Import the updated profile on each device to use the new settings.');
  const flag = (key: 'internet' | 'lan' | 'admin' | 'between', yes: string, no: string): void => {
    if (before !== undefined && before[key] !== after[key]) out.push(after[key] ? yes : no);
  };
  flag(
    'internet',
    'VPN clients can now use your home internet connection.',
    'VPN clients can no longer use your home internet connection.',
  );
  flag('lan', 'Devices can now reach your home network.', 'Devices can no longer reach your home network.');
  flag(
    'admin',
    'VPN clients can now access the router’s web interface and SSH.',
    'VPN clients can no longer access the router’s web interface or SSH.',
  );
  flag('between', 'Devices can now reach each other.', 'Devices can no longer reach each other.');
  for (const p of after.peers) {
    const old = before?.peers.find((x) => x.section === p.section);
    if (old === undefined) out.push(`Added ${peerLabel(p)}. Scan the QR code or import the configuration file on the device.`);
    else {
      if (old.enabled !== p.enabled)
        out.push(p.enabled ? `${peerLabel(p)} can connect again.` : `Connections from ${peerLabel(p)} are paused.`);
      if (old.dns !== p.dns) out.push(`DNS settings changed for ${peerLabel(p)}. Import the updated profile on that device.`);
    }
  }
  for (const p of before?.peers ?? [])
    if (!after.peers.some((x) => x.section === p.section)) out.push(`Removed ${peerLabel(p)} and revoked its key.`);
  if (out.length === 0) out.push('Saved.');
  return out;
}

// ---- a device's config ----

/** What devices connect to: the hostname set, or the internet port's address. */
export function endpointHost(f: ServerForm, d: ServerData): string | undefined {
  const set = f.endpoint.trim();
  return set !== '' ? set : d.wan.ipv4;
}

/**
 * The config a device's WireGuard app imports: everything through home, or
 * only the home network (and the tunnel) with the rest going out directly.
 */
export function peerConfig(p: PeerForm, f: ServerForm, d: ServerData, everything: boolean): string | undefined {
  const host = endpointHost(f, d);
  if (p.privateKey === '' || d.publicKey === undefined || host === undefined) return undefined;
  const dns = dnsOf(f, d, p);
  const home = [
    subnetOf(f.address, f.prefix),
    ...(d.lan === undefined ? [] : [`${intToIp(d.lan.ip - (d.lan.ip % 2 ** (32 - d.lan.prefix)))}/${String(d.lan.prefix)}`]),
    // a DNS server on another network of this router
    ...dns.flatMap((s) => {
      const ip = ipToInt(s);
      const known =
        ip === undefined || !isPrivate(ip) || inRange(ip, d.lan) || subnetOf(s, f.prefix) === subnetOf(f.address, f.prefix);
      return known ? [] : [`${s}/32`];
    }),
  ];
  return formatConf({
    privateKey: p.privateKey,
    address: `${p.ip}/32`,
    dns,
    disguise: disguiseConf(f.disguise),
    peerPublicKey: d.publicKey,
    presharedKey: p.presharedKey,
    endpoint: joinEndpoint(host, f.port),
    allowedIps: everything ? ['0.0.0.0/0', '::/0'] : home,
    keepalive: KEEPALIVE,
  });
}

/** A file name for the config: its device's name, as the apps show it. */
export function confFileName(p: PeerForm): string {
  const base = peerLabel(p)
    .replace(/[^A-Za-z0-9_=+.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 15);
  return `${base === '' ? 'home' : base}.conf`;
}
