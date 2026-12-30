import { tr } from '@/lib/i18n';
// What Performance tuning writes. Flow offload is firewall defaults.
// Packet steering is OpenWrt's own network.globals option, not a
// board script. CPU policy, TCP congestion control, and conntrack max
// are stock Linux controls persisted on every boot by milkflint-tuning.

export type Steering = '0' | '1' | '2';

export const CONNTRACK_PRESETS = [
  {
    value: 'auto',
    get label(): string {
      return tr('Auto (kernel default)');
    },
  },
  {
    value: '65536',
    get label(): string {
      return tr('65,536 connections');
    },
  },
  {
    value: '131072',
    get label(): string {
      return tr('131,072 connections');
    },
  },
  {
    value: '262144',
    get label(): string {
      return tr('262,144 connections');
    },
  },
] as const;

export interface TuningForm {
  flow: boolean;
  flowHw: boolean;
  steering: Steering;
  governor: string;
  tcpCc?: string;
  conntrackSetting?: string;
}

/** As OpenWrt reads it: only '0' is off, and no choice is the same as '1'. */
export function steeringValue(value: string | undefined): Steering {
  return value === '0' || value === '2' ? value : '1';
}

/** Hardware offload cannot stay on while a Smart Queue is enabled. */
export function hardwareAllowed(flowHw: boolean, sqmOn: boolean): boolean {
  return !(flowHw && sqmOn);
}

/** Keep fw4's flow_offloading and flow_offloading_hw strictly consistent. */
export function applyFlowChoice(
  current: { flow: boolean; flowHw: boolean },
  patch: { flow?: boolean; flowHw?: boolean },
  sqmOn: boolean,
): { flow: boolean; flowHw: boolean } {
  const nextFlow = patch.flow ?? current.flow;
  let nextHw = patch.flowHw ?? current.flowHw;
  if (patch.flow === false) nextHw = false;
  if (patch.flowHw === true && !sqmOn) return { flow: true, flowHw: true };
  if (sqmOn) nextHw = false;
  return { flow: nextFlow, flowHw: nextFlow ? nextHw : false };
}

export function tuningChanges(form: TuningForm, sqmOn: boolean): { flowHw: boolean; blocked: boolean } {
  if (form.flowHw && sqmOn) return { flowHw: false, blocked: true };
  if (!form.flow && form.flowHw) return { flowHw: false, blocked: false };
  return { flowHw: form.flowHw, blocked: false };
}
