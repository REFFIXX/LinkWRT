// "Why is it slow?": one answer, what helps, and the checks behind it. Every
// number is one the router has already (Home's poll and Network Quality), so
// opening this page puts nothing on the line. model.ts decides.
import { CircleCheckIcon, CircleHelpIcon, CircleXIcon, LoaderCircleIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactElement, useId, useMemo, useState } from 'react';
import { CardHeading } from '@/components/card-heading';
import { PageHeader } from '@/components/layout/page-header';
import { GoLink } from '@/components/page-kit';
import { FormSkeleton, LoadError } from '@/components/page-states';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useLoad } from '@/hooks/use-load';
import { usePoll } from '@/hooks/use-poll';
import { getConfig } from '@/lib/api/uci';
import { useWifi } from '@/lib/device';
import { useRouterMode } from '@/lib/router-mode';
import { cn } from '@/lib/utils';
import { limitOf } from '../clients/limits';
import { deviceLabel } from '../clients/model';
import { responsiveness } from '../dashboard/model';
import { type Client, type Dashboard, useDashboard } from '../dashboard/use-dashboard';
import { getStatus, type Status } from '../network-quality/api';
import { summarize } from '../network-quality/score';
import { type Check, type CheckState, diagnose, type Measured } from './model';

const ALL = 'all';
const CABLE = 'cable';
const LOOKS = 5;

const MARK: Record<CheckState, { icon: typeof CircleCheckIcon; color: string; word: string }> = {
  ok: { icon: CircleCheckIcon, color: 'text-success', word: 'Good' },
  warning: { icon: TriangleAlertIcon, color: 'text-warning', word: 'Warning' },
  bad: { icon: CircleXIcon, color: 'text-destructive', word: 'Problem' },
  unknown: { icon: CircleHelpIcon, color: 'text-muted-foreground', word: 'Unknown' },
};

function Mark({ state, className }: { state: CheckState; className?: string }): ReactElement {
  const { icon: Icon, color, word } = MARK[state];
  return <Icon role="img" aria-label={word} className={cn('shrink-0', color, className)} />;
}

const rateOf = (c: Client): number => (c.down ?? 0) + (c.up ?? 0);

function measured(
  d: Dashboard,
  quality: Status | undefined,
  cores: readonly number[],
  ap: boolean,
  device: Measured['device'],
): Measured {
  const on = quality?.enabled === true ? quality : undefined;
  const last = d.history.at(-1);
  const busiest = d.clients.reduce<Client | undefined>(
    (a, c) => (rateOf(c) > (a === undefined ? 0 : rateOf(a)) ? c : a),
    undefined,
  );
  return {
    ap,
    wanUp: d.wan?.up,
    measures: quality?.enabled,
    line: on === undefined ? undefined : responsiveness(on.samples, on.now),
    dns: on === undefined ? undefined : summarize(on.samples.filter((s) => s.t > on.now - 300)).probes.dns,
    down: last?.wanDown,
    up: last?.wanUp,
    queues: d.cake,
    busiest: busiest === undefined ? undefined : { name: deviceLabel(busiest.name), rate: rateOf(busiest) },
    wanPort: d.ports.find((p) => p.wan && p.link),
    cores,
    device,
  };
}

function CheckRow({ check }: { check: Check }): ReactElement {
  return (
    <li className="flex gap-3 py-3 first:pt-0 last:pb-0">
      <Mark state={check.state} className="mt-0.5 size-5" />
      <div className="min-w-0">
        <h3 className="text-sm font-medium break-words">{check.title}</h3>
        <p className="text-sm break-words text-muted-foreground">{check.text}</p>
      </div>
    </li>
  );
}

export function WhySlowPage(): ReactElement {
  const ap = useRouterMode() === 'ap';
  const wifi = useWifi();
  const { data, error, refresh } = useDashboard();
  const quality = usePoll(() => getStatus(0), 10_000);
  const limits = useLoad(() => getConfig('milkflint'));
  const [pick, setPick] = useState(ALL);
  const id = useId();

  // the busiest core at each of the last looks
  const [looks, setLooks] = useState<{ of: Dashboard | undefined; cores: readonly number[] }>({ of: undefined, cores: [] });
  if (data !== looks.of) {
    const cores = data === undefined || data.cores.length === 0 ? looks.cores : [...looks.cores, Math.max(...data.cores)];
    setLooks({ of: data, cores: cores.slice(-LOOKS) });
  }

  const devices = useMemo(
    () =>
      [...(data?.clients ?? [])].sort((a, b) =>
        `${deviceLabel(a.name)} ${a.mac}`.localeCompare(`${deviceLabel(b.name)} ${b.mac}`),
      ),
    [data],
  );

  const header = (
    <PageHeader
      title="Performance Diagnostics"
      description="Check for common causes of slow connections using current router measurements."
    />
  );
  if (data === undefined)
    return (
      <>
        {header}
        {error === undefined ? <FormSkeleton /> : <LoadError error={error} retry={refresh} />}
      </>
    );

  const client = devices.find((c) => c.mac === pick);
  const gone = pick !== ALL && pick !== CABLE && client === undefined;
  const limit = client === undefined ? undefined : limitOf(limits.data ?? [], client.mac);
  const device: Measured['device'] =
    pick === CABLE
      ? { name: 'Wired device', wifi: undefined, limitDown: '', limitUp: '' }
      : client === undefined
        ? undefined
        : {
            name: deviceLabel(client.name),
            wifi: { band: client.band, signal: client.signal, snr: client.snr, toDevice: client.txRate },
            limitDown: limit?.down ?? '',
            limitUp: limit?.up ?? '',
          };
  const { answer, measuring, blind, checks } = diagnose(measured(data, quality.data, looks.cores, ap, device));
  const state: CheckState = answer?.state ?? (measuring || blind !== undefined ? 'unknown' : 'ok');
  const go = answer === undefined ? (measuring ? undefined : blind?.go) : answer.go;

  const hint = !wifi
    ? 'If only one site or app is slow, compare it with another service. For a single wireless device, check the signal at its access point.'
    : pick === ALL
      ? 'If only one device is affected, select it above. If the problem is limited to one site or app, compare it with another service.'
      : 'If only one site or app is slow, compare it with another service. Run these checks again while the issue is occurring.';

  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        {wifi && (
          <div className="flex max-w-sm flex-col gap-2">
            <Label htmlFor={id}>Affected device</Label>
            <Select value={gone ? ALL : pick} onValueChange={setPick}>
              <SelectTrigger id={id} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All devices</SelectItem>
                <SelectItem value={CABLE}>Wired device</SelectItem>
                {devices.map((c) => (
                  <SelectItem key={c.mac} value={c.mac}>
                    {deviceLabel(c.name)}
                    {c.name === undefined ? ` (${c.mac})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {gone && (
              <p className="text-sm text-muted-foreground">
                The selected device disconnected from Wi-Fi. Showing network-wide results.
              </p>
            )}
          </div>
        )}

        <Card role="status" aria-label="Diagnostic summary">
          <CardContent className="flex gap-4">
            {state === 'unknown' && measuring ? (
              <LoaderCircleIcon className="size-8 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <Mark state={state} className="size-8" />
            )}
            <div className="flex min-w-0 flex-col gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-pretty break-words">
                {answer?.text ??
                  (measuring
                    ? 'Checking for performance issues…'
                    : blind === undefined
                      ? 'No performance issues detected right now.'
                      : `No issues detected in the available measurements. ${blind.text}`)}
              </h2>
              <p className="max-w-prose text-sm text-pretty text-muted-foreground">
                {answer === undefined ? hint : answer.advice}
              </p>
              {go !== undefined && <GoLink href={`#/${go.page}`}>{go.label}</GoLink>}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeading title="Diagnostic details" />
          <CardContent>
            <ul className="divide-y">
              {checks.map((c) => (
                <CheckRow key={c.id} check={c} />
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
