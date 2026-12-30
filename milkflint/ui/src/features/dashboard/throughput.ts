import type { NetworkDevice, NetworkInterface } from '@/lib/api/network';
import type { AccessPoint } from '@/lib/api/wireless';
import { larger } from './model';

type Devices = Readonly<Record<string, NetworkDevice>>;

// netifd can report a named VLAN or an implicit port.VID device.
function vlanParent(name: string, device: NetworkDevice | undefined): string | undefined {
  const match = /^(.+)\.\d+$/.exec(name);
  if (
    !['8021q', '8021ad', 'vlan'].includes(device?.type?.toLowerCase() ?? '') &&
    !((match !== null || (device?.parent ?? '') !== '') && (device?.type === undefined || device.type === 'Network device'))
  )
    return undefined;
  return device?.parent ?? match?.[1];
}

/**
 * Offloaded frames can bypass a VLAN's counters. Use the physical counters
 * only when this WAN has the port to itself. On a shared trunk, the logical
 * interface is the only source that separates internet and local traffic.
 */
export function wanCounterDevice(
  wan: NetworkInterface | undefined,
  devices: Devices,
  interfaces: readonly NetworkInterface[],
): string | undefined {
  const fallback = wan?.l3_device ?? wan?.device;
  if (!wan || fallback === undefined) return fallback;
  const name = wan.device ?? fallback;
  const parent = vlanParent(name, devices[name]);
  if (parent === undefined || parent === '' || !devices[parent]?.statistics || devices[parent]['bridge-members'] !== undefined)
    return fallback;
  const onParent = (dev: string | undefined): boolean =>
    dev !== undefined && dev !== name && (dev === parent || vlanParent(dev, devices[dev]) === parent);
  if (interfaces.some((i) => i !== wan && (onParent(i.device) || onParent(i.l3_device)))) return fallback;
  for (const [dev, info] of Object.entries(devices)) {
    if (dev !== name && vlanParent(dev, info) === parent) return fallback;
    if (info['bridge-members']?.some(onParent) === true) return fallback;
  }
  return parent;
}

interface Rates {
  down: number | undefined;
  up: number | undefined;
}
interface Counters {
  tx: number | undefined;
  rx: number | undefined;
  connected: number | undefined;
}
export type StationCounters = Map<string, Counters>;

export function rate(previous: number | undefined, current: number | undefined, seconds: number): number | undefined {
  // A delayed poll can finish almost at the same time as the next one.
  if (previous === undefined || current === undefined || seconds < 0.5 || current < previous) return undefined;
  return ((current - previous) * 8) / seconds;
}

function add(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined ? b : b === undefined ? a : a + b;
}

// An offloaded transfer may appear only in the station counters. The AP
// counters include broadcasts and can also contain the same transfer. Take
// the higher rate per AP and direction to avoid counting the traffic twice.
export function wirelessRates(
  aps: readonly Pick<AccessPoint, 'ifname' | 'stations'>[],
  previous: ReadonlyMap<string, Counters> | undefined,
  seconds: number,
  interfaceRate: (device: string, direction: 'rx' | 'tx') => number | undefined,
): { counters: StationCounters; clients: Map<string, Rates>; radios: Map<string, Rates> } {
  const counters: StationCounters = new Map();
  const clients = new Map<string, Rates>();
  const radios = new Map<string, Rates>();
  for (const { ifname, stations } of aps) {
    let down: number | undefined;
    let up: number | undefined;
    for (const station of stations) {
      // A client can join another AP with an independent byte counter.
      const mac = station.mac.toLowerCase();
      const key = `${ifname}/${mac}`;
      const before = previous?.get(key);
      const current = { tx: station.tx?.bytes, rx: station.rx?.bytes, connected: station.connected_time };
      counters.set(key, current);
      if (before?.connected !== undefined && current.connected !== undefined && current.connected < before.connected) continue;
      const tx = rate(before?.tx, current.tx, seconds);
      const rx = rate(before?.rx, current.rx, seconds);
      const client = clients.get(mac);
      clients.set(mac, { down: add(client?.down, tx), up: add(client?.up, rx) });
      down = add(down, tx);
      up = add(up, rx);
    }
    radios.set(ifname, { down: larger(down, interfaceRate(ifname, 'tx')), up: larger(up, interfaceRate(ifname, 'rx')) });
  }
  return { counters, clients, radios };
}
