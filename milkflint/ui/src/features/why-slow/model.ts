// One answer to "why is it slow?", out of what the router measures anyway.
// Each check says what it saw, or that it can't know. The answer is the first
// one that found something, in the order a problem reaches a person: without
// internet nothing else matters, and a bad Wi-Fi link slows down everything
// behind it. A check never blames without a number that says so.
import { CORE_BUSY, ms, type Responsiveness, SHAPING_BUSY, shapingShare } from '@/features/dashboard/model';
import { type Port, speedText } from '@/features/dashboard/ports';
import type { FeatureId } from '@/features/ids';
import type { ProbeSummary } from '@/features/network-quality/score';
import { classifyClientLink } from '@/features/wifi-health/model';
import { formatBitrate } from '@/lib/format';

export interface SlowDevice {
  name: string;
  /** The Wi-Fi link; undefined for a device on a cable. */
  wifi:
    { band: string | undefined; signal: number | undefined; snr: number | undefined; toDevice: number | undefined } | undefined;
  /** The limit a person gave it, Mbit/s as typed; empty for none. */
  limitDown: string;
  limitUp: string;
}

export interface Measured {
  /** An access point: its internet is the main router's. */
  ap: boolean;
  /** The internet connection has an address; undefined when the router doesn't say. */
  wanUp: boolean | undefined;
  /** Network Quality is on; undefined while the router did not say yet. */
  measures: boolean | undefined;
  /** Network Quality's pings; undefined while it is off. */
  line: Responsiveness | undefined;
  dns: ProbeSummary | undefined;
  /** The internet's traffic now, bit/s. */
  down: number | undefined;
  up: number | undefined;
  /** Smart Queue's directions; empty while it is off. */
  queues: readonly { download: boolean; rate: number | undefined; bandwidth: number | undefined }[];
  /** The busiest devices on the Wi-Fi now. */
  busiest: { name: string; rate: number } | undefined;
  /** The internet's port. */
  wanPort: Pick<Port, 'mbit' | 'maxMbit' | 'half'> | undefined;
  /** The busiest core at each of the last looks, 0..1, oldest first. */
  cores: readonly number[];
  device: SlowDevice | undefined;
}

export type CheckState = 'ok' | 'warning' | 'bad' | 'unknown';

export interface Check {
  id: 'internet' | 'device' | 'busy' | 'dns' | 'router';
  title: string;
  state: CheckState;
  /** What it is, in one sentence. */
  text: string;
  /** It is unknown, and waiting does not change that. */
  stays?: true;
  /** What helps, for a check that found something. */
  advice?: string;
  go?: { page: FeatureId; label: string };
}

/** Fewer tries than this in five minutes say nothing yet. */
const MIN_ROUNDS = 6;
/** How often it was asked, with or without an answer (at least one answer). */
const rounds = (p: ProbeSummary): number => (p.loss < 1 ? Math.round(p.answered / (1 - p.loss)) : MIN_ROUNDS);
/** Looks at the cores that must all be busy: one alone is a page that opened. */
const CORE_LOOKS = 4;
/** Traffic below this doesn't fill a line. */
const BUSY_BPS = 1e6;
const DNS_SLOW_MS = 150;
const DNS_LOSS = 0.1;

const quality = { page: 'network-quality', label: 'Network Quality' } as const;

function internetCheck(m: Measured): Check {
  const base = { id: 'internet', title: 'Internet connection' } as const;
  if (!m.ap && m.wanUp === false && typeof m.line?.now !== 'number')
    return {
      ...base,
      state: 'bad',
      text: 'The router has no internet connection.',
      advice:
        'Check the cable between the router and modem, then restart the modem. If the connection stays offline, contact your internet provider.',
      go: { page: 'internet', label: 'Internet' },
    };
  const p = m.wanPort;
  if (!m.ap && p?.half === true)
    return {
      ...base,
      state: 'bad',
      text: 'The WAN port is operating in half-duplex mode. It can’t send and receive data at the same time.',
      advice: 'Check the connectors and try a different Ethernet cable between the router and modem.',
    };
  if (!m.ap && p?.mbit !== undefined && p.mbit <= 100 && (p.maxMbit ?? 0) > 100)
    return {
      ...base,
      state: 'warning',
      text: `The WAN link negotiated ${speedText(p.mbit)}. This port supports up to ${speedText(p.maxMbit ?? 0)}.`,
      advice: 'If your internet plan supports higher speeds, try a Cat 5e or better cable and check the modem’s port speed.',
    };
  if (m.measures === undefined) return { ...base, state: 'unknown', text: 'Checking the internet connection…' };
  if (m.line === undefined)
    return {
      ...base,
      state: 'unknown',
      stays: true,
      text: 'Enable Network Quality to measure latency and packet loss.',
      go: quality,
    };
  const { recent, hour, state } = m.line;
  if (recent.answered === 0 && recent.loss === 0)
    return { ...base, state: 'unknown', text: 'Collecting samples. This can take a few minutes.' };
  if (recent.answered === 0)
    return {
      ...base,
      state: 'bad',
      text: 'No internet monitoring target responded in the last five minutes.',
      advice: 'Restart the modem. If the problem persists, contact your internet provider.',
      go: quality,
    };
  if (rounds(recent) < MIN_ROUNDS) return { ...base, state: 'unknown', text: 'Collecting samples. This can take a few minutes.' };
  if (recent.loss > 0.02)
    return {
      ...base,
      state: 'bad',
      text: `Packet loss over the last five minutes: ${String(Math.max(1, Math.round(recent.loss * 100)))}%.`,
      advice: isBusy(m)
        ? 'Heavy traffic can cause packet loss. Check again when network usage drops.'
        : 'Local traffic is low. Check the WAN cable. If packet loss continues, share these results with your internet provider.',
      go: quality,
    };
  if (state.label === 'Slower than usual' && !isBusy(m))
    return {
      ...base,
      state: 'warning',
      text: `Latency is above normal (${ms(recent.typical ?? 0)} recently, compared with ${ms(hour.typical ?? 0)} over the last hour).`,
      advice: 'Local traffic is low. Check again later to see if the delay persists.',
      go: quality,
    };
  return { ...base, state: 'ok', text: `Latency is normal (${ms(recent.typical ?? 0)}). No packet loss detected.` };
}

function isBusy(m: Measured): boolean {
  return Math.max(m.down ?? 0, m.up ?? 0) >= BUSY_BPS;
}

function busyCheck(m: Measured): Check {
  const base = { id: 'busy', title: 'Bandwidth usage' } as const;
  if (m.down === undefined || m.up === undefined) return { ...base, state: 'unknown', text: 'Measuring traffic…' };
  const upload = m.up > m.down;
  const most =
    m.busiest !== undefined && m.busiest.rate >= BUSY_BPS
      ? ` Highest Wi-Fi usage: ${m.busiest.name} (${formatBitrate(m.busiest.rate)}).`
      : '';
  const full = m.queues.find((q) => shapingShare(q) >= SHAPING_BUSY);
  const slower = m.line?.state.label === 'Slower than usual';
  if (full !== undefined)
    return {
      ...base,
      state: 'warning',
      text: `Current ${full.download ? 'download' : 'upload'} traffic is near the Smart Queue limit (${formatBitrate(full.rate ?? 0)} of ${formatBitrate(full.bandwidth ?? 0)}).${most}`,
      advice: slower
        ? 'Latency has increased under load. Try lowering the corresponding Smart Queue limit slightly.'
        : 'Smart Queue shares bandwidth to keep calls and games responsive. Downloads may take longer while the connection is busy.',
      go: { page: 'sqm', label: 'Smart Queue' },
    };
  if (slower && isBusy(m))
    return {
      ...base,
      state: 'bad',
      text: `Heavy ${upload ? 'upload' : 'download'} traffic (${formatBitrate(upload ? m.up : m.down)}) coincides with higher latency.${most}`,
      advice:
        m.queues.length > 0
          ? 'Set the Smart Queue limits just below your measured upload and download speeds, then check latency again.'
          : 'Smart Queue can reduce delays during large transfers by sharing bandwidth between devices.',
      ...(m.ap ? {} : { go: { page: 'sqm', label: 'Smart Queue' } as const }),
    };
  return { ...base, state: 'ok', text: `Current traffic: ${formatBitrate(m.down)} down and ${formatBitrate(m.up)} up.${most}` };
}

/** Bits a second to a device: less than the slowest usual link of Wi-Fi 4. */
const SLOW_LINK = 72e6;

function deviceCheck(d: SlowDevice): Check {
  const base = { id: 'device', title: d.name } as const;
  if (d.limitDown !== '' || d.limitUp !== '') {
    const parts = [
      ...(d.limitDown === '' ? [] : [`${d.limitDown} Mbit/s down`]),
      ...(d.limitUp === '' ? [] : [`${d.limitUp} Mbit/s up`]),
    ];
    return {
      ...base,
      state: 'warning',
      text: `Device speed limit: ${parts.join(' and ')}.`,
      advice: 'To adjust or remove the limit, select this device under All Devices.',
      go: { page: 'clients', label: 'All Devices' },
    };
  }
  const w = d.wifi;
  if (w === undefined)
    return { ...base, state: 'ok', text: 'This device uses Ethernet. Wi-Fi signal quality doesn’t affect this link.' };
  const noise = w.signal !== undefined && w.snr !== undefined ? w.signal - w.snr : undefined;
  const { grade } = classifyClientLink(w.signal, noise);
  const seen = `${w.band ?? 'Wi-Fi'}, signal ${w.signal === undefined ? 'unknown' : `${String(w.signal)} dBm`}${w.toDevice === undefined ? '' : `, link ${formatBitrate(w.toDevice)}`}`;
  if (grade === 'unknown') return { ...base, state: 'unknown', text: 'No signal reading is available for this device yet.' };
  const good = grade === 'strong' || grade === 'good';
  // a good signal at a low speed is often a device that saves power, or an old one
  const near = good && w.toDevice !== undefined && w.toDevice < SLOW_LINK;
  if (good && !near) return { ...base, state: 'ok', text: `Good Wi-Fi signal (${seen}).` };
  return {
    ...base,
    state: grade === 'poor' ? 'bad' : 'warning',
    text: near ? `The signal is strong, but the Wi-Fi link rate is low (${seen}).` : `Weak Wi-Fi signal (${seen}).`,
    advice: near
      ? 'Idle devices may reduce their link speed to save power. Start a download and check again. If the rate stays low, check device capabilities and channel congestion.'
      : 'Move the device closer to the router or reposition the router. For distant rooms, consider an access point connected by Ethernet.',
    go: { page: 'wifi-health', label: 'Wi-Fi Health' },
  };
}

function dnsCheck(m: Measured): Check {
  const base = { id: 'dns', title: 'DNS resolution' } as const;
  const d = m.dns;
  if (m.measures === false)
    return { ...base, state: 'unknown', stays: true, text: 'Enable Network Quality to measure DNS response times.', go: quality };
  if (d === undefined || (d.answered === 0 && d.loss === 0))
    return { ...base, state: 'unknown', text: 'Waiting for the first DNS sample.' };
  const go = { page: 'dns', label: 'DNS' } as const;
  const advice = 'Slow DNS lookups can delay page loads. Try a different DNS server and compare response times.';
  if (d.answered === 0)
    return { ...base, state: 'bad', text: 'The DNS server is not responding. Domain names may fail to resolve.', advice, go };
  if (rounds(d) < MIN_ROUNDS) return { ...base, state: 'unknown', text: 'Collecting samples. This can take a few minutes.' };
  if (d.loss > DNS_LOSS)
    return {
      ...base,
      state: 'bad',
      text: `The DNS server did not respond to ${String(Math.round(d.loss * 100))}% of queries in the last five minutes.`,
      advice,
      go,
    };
  if ((d.typical ?? 0) > DNS_SLOW_MS)
    return { ...base, state: 'warning', text: `Slow DNS response time (${ms(d.typical ?? 0)} per lookup).`, advice, go };
  return { ...base, state: 'ok', text: `DNS response time: ${ms(d.typical ?? 0)} per lookup.` };
}

function routerCheck(m: Measured): Check {
  const base = { id: 'router', title: 'Router CPU' } as const;
  const looks = m.cores.slice(-CORE_LOOKS);
  if (looks.length < CORE_LOOKS) return { ...base, state: 'unknown', text: 'Measuring CPU usage…' };
  if (looks.every((c) => c >= CORE_BUSY))
    return {
      ...base,
      state: 'warning',
      text: 'Sustained high usage on one CPU core may limit throughput.',
      advice: 'Check for CPU-intensive processes, VPN traffic or high Smart Queue rates.',
      go: { page: 'startup', label: 'Startup' },
    };
  return {
    ...base,
    state: 'ok',
    text: `CPU load is normal. The busiest core is at ${String(Math.round((looks.at(-1) ?? 0) * 100))}%.`,
  };
}

export interface Diagnosis {
  /** The check that gives the answer; undefined when none found something. */
  answer: Check | undefined;
  /** Not everything is measured yet. */
  measuring: boolean;
  /** What it can't know, however long it looks. */
  blind: Check | undefined;
  checks: Check[];
}

export function diagnose(m: Measured): Diagnosis {
  const checks = [
    internetCheck(m),
    ...(m.device === undefined ? [] : [deviceCheck(m.device)]),
    busyCheck(m),
    dnsCheck(m),
    routerCheck(m),
  ];
  const offline = checks[0]?.id === 'internet' && checks[0].state === 'bad' ? checks[0] : undefined;
  const answer = offline ?? checks.find((c) => c.state === 'bad') ?? checks.find((c) => c.state === 'warning');
  return {
    answer,
    measuring: checks.some((c) => c.state === 'unknown' && c.stays !== true),
    blind: checks.find((c) => c.stays === true),
    checks,
  };
}
