import { tr } from '@/lib/i18n';
import { z } from 'zod';
import { getDevices, getInterfaces, type NetworkDevice, type NetworkInterface } from '@/lib/api/network';
import { getConfig, type Section } from '@/lib/api/uci';
import { getWirelessStatus, type RadioStatus } from '@/lib/api/wireless';
import { call } from '@/lib/ubus';
import { networkNames } from './names';

export interface NetworkDevicesData {
  sections: Section[];
  devices: Record<string, NetworkDevice>;
  interfaces: NetworkInterface[];
  wireless: Record<string, RadioStatus>;
  /** What the person calls a network, by interface and by bridge: guest2 and br-guest2 are "Guests". */
  names: Record<string, string>;
}

export async function loadNetworkDevicesData(): Promise<NetworkDevicesData> {
  const [sections, devices, interfaces, milkflint, wireless] = await Promise.all([
    getConfig('network'),
    getDevices().catch((): Record<string, NetworkDevice> => ({})),
    getInterfaces().catch((): NetworkInterface[] => []),
    getConfig('milkflint').catch((): Section[] => []),
    getWirelessStatus().catch((): Record<string, RadioStatus> => ({})),
  ]);
  return { sections, devices, interfaces, wireless, names: networkNames(sections, milkflint) };
}

export type NetIfaceOp = 'up' | 'down' | 'renew' | 'restart';

const actionReply = z.object({ ok: z.boolean(), error: z.string().optional() }).loose();

export async function runInterfaceAction(name: string, op: NetIfaceOp): Promise<void> {
  const r = await call('milkflint.netiface', 'action', { name, op }, actionReply);
  if (!r.ok) throw new Error(r.error ?? tr('Interface {0} action "{1}" failed.', name, op));
}
