import { tr } from '@/lib/i18n';
import { z } from 'zod';
import { getInterfaces, type NetworkInterface } from '@/lib/api/network';
import { getConfig } from '@/lib/api/uci';
import { call } from '@/lib/ubus';
import { controlMwan3, type Mwan3ServiceState, readMwan3Config, readMwan3Service, readMwan3Status } from '../mwan3/api';
import type { ModemConfigs } from './model';

const statusSchema = z.object({
  devices: z.array(
    z.object({
      /** the kernel's network device: usb0, eth3, wwan0 */
      netdev: z.string(),
      proto: z.enum(['dhcp', 'qmi', 'mbim']),
      /** /dev/cdc-wdm0 for a modem that has to be dialled, '' otherwise */
      control: z.string(),
      maker: z.string(),
      product: z.string(),
      usb_id: z.string(),
    }),
  ),
  /** the router can cut the power of the USB port */
  restart_usb: z.boolean().optional(),
  iphone: z.boolean(),
  /** the service that pairs with an iPhone: 'missing' on an OpenWrt without it */
  pairing: z.enum(['missing', 'off', 'on']),
  dialers: z.object({ qmi: z.boolean(), mbim: z.boolean() }),
});
export type ModemStatus = z.output<typeof statusSchema>;
export type ModemDevice = ModemStatus['devices'][number];

const signalSchema = z
  .object({
    age: z.number().nonnegative(),
    main: z.boolean(),
    check: z.object({ age: z.number().nonnegative(), ok: z.boolean() }).nullish(),
    reading: z.object({
      generation: z.enum(['2G', '3G', '4G', '5G']).nullish(),
      network: z.string().nullish(),
      dbm: z.number().nullish(),
      sinr: z.number().nullish(),
      operator: z.string().nullish(),
      roaming: z.boolean().nullish(),
      bytes: z.number().nonnegative().nullish(),
      connected: z.boolean().nullish(),
    }),
  })
  .partial();

export type Signal = z.output<typeof signalSchema> & { expires: number; checked: number };

export async function loadSignal(device: string): Promise<Signal> {
  const start = Date.now();
  const signal = await call('milkflint.modem', 'signal', { device }, signalSchema);
  const expires = start + (60 - (signal.age ?? 60)) * 1000;
  return { ...signal, expires, checked: start - (signal.check?.age ?? 0) * 1000 };
}

export interface ModemData {
  status: ModemStatus;
  configs: ModemConfigs;
  interfaces: NetworkInterface[];
  service: Mwan3ServiceState;
  policies: Awaited<ReturnType<typeof readMwan3Status>>;
}

export async function loadConfigs(): Promise<ModemConfigs> {
  const [network, firewall, mwan3] = await Promise.all([getConfig('network'), getConfig('firewall'), readMwan3Config()]);
  return { network, firewall, mwan3 };
}

export async function loadModem(): Promise<ModemData> {
  const [status, configs, interfaces, service] = await Promise.all([
    call('milkflint.modem', 'status', {}, statusSchema),
    loadConfigs(),
    getInterfaces(),
    readMwan3Service(),
  ]);
  const policies = service.running ? await readMwan3Status().catch(() => undefined) : undefined;
  return { status, configs, interfaces, service, policies };
}

/** Start (or stop) the service that pairs with an iPhone. */
export async function pairIphone(on: boolean): Promise<void> {
  const r = await call('milkflint.modem', 'iphone', { on }, z.object({ ok: z.boolean(), error: z.string().optional() }));
  if (!r.ok) throw new Error(r.error ?? tr('The pairing service did not start.'));
}

/** Cut the power of the USB port for 5 seconds. */
export async function restartUsb(): Promise<void> {
  const r = await call('milkflint.modem', 'restart_usb', {}, z.object({ ok: z.boolean(), error: z.string().optional() }));
  if (!r.ok) throw new Error(r.error ?? 'The USB port did not restart.');
}

/**
 * Multi-WAN is off until someone needs it. Once it runs, saving its config
 * makes procd reload it, so there is nothing to do here.
 */
export async function ensureMwan3Running(tries = 4, pauseMs = 5000): Promise<void> {
  for (let left = tries - 1; ; left--) {
    try {
      const service = await readMwan3Service();
      if (!service.enabled || !service.running) await controlMwan3('enable');
      return;
    } catch (err) {
      // a phone loses the Wi-Fi for a moment when the router joins another network
      if (left <= 0) throw err;
      await new Promise((done) => setTimeout(done, pauseMs));
    }
  }
}
