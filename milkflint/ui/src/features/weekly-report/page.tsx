import { tr } from '@/lib/i18n';
// The week at a glance: what was used, when the internet was away, what was
// blocked, and how the Wi-Fi did. The router adds it up by itself
// (features/watch on the router), and keeps 12 weeks.
import { type ReactElement, useState } from 'react';
import { CardHeading, InfoRow } from '@/components/card-heading';
import { PageHeader } from '@/components/layout/page-header';
import { Answer, AnswerCell, Figure, GoLink } from '@/components/page-kit';
import { LoadError, FormSkeleton } from '@/components/page-states';
import { PowerSwitch } from '@/components/power-switch';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useLoad } from '@/hooks/use-load';
import { formatBytes, formatDuration, formatNumber, formatPercent } from '@/lib/format';
import { useWifi } from '@/lib/device';
import { LOCALE } from '@/lib/locale';
import { href } from '@/lib/router';
import { errorMessage } from '@/lib/utils';
import { loadNames } from '../data-statistics/api';
import { UNNAMED_DEVICE } from '../clients/model';
import { clearWeeklyReport, getWeeklyReport, setWeeklyReport, type Week } from './api';
import { change, uptime, weekLabel } from './model';

async function load(): Promise<{ report: Awaited<ReturnType<typeof getWeeklyReport>>; names: Map<string, string> }> {
  const [report, names] = await Promise.all([getWeeklyReport(), loadNames()]);
  return { report, names };
}

const when = (t: number): string =>
  new Date(t * 1000).toLocaleString(LOCALE, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function Empty({ children }: { children: string }): ReactElement {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function WeekCards({ week, before, names }: { week: Week; before: Week | undefined; names: Map<string, string> }): ReactElement {
  const wifi = useWifi();
  const name = (mac: string): string => names.get(mac) ?? `${UNNAMED_DEVICE} (${mac})`;
  const more = change(week, before);
  const blocked = week.firewall + week.dns_blocked;
  return (
    <>
      <Answer columns={4} label={tr('The week in short')}>
        <AnswerCell title={tr('Data used')} value={<Figure>{formatBytes(week.down + week.up)}</Figure>}>
          {formatBytes(week.down)} {tr('down,')} {formatBytes(week.up)} {tr('up')}
          {more !== undefined &&
            tr('. {0} {1} than the week before', formatPercent(Math.abs(more)), more >= 0 ? tr('more') : tr('less'))}
        </AnswerCell>
        <AnswerCell title="Internet" value={<Figure>{formatPercent(uptime(week))}</Figure>}>
          {week.outages.length === 0
            ? tr('No outages')
            : tr(
                '{0} {1}, {2} in total',
                formatNumber(week.outages.length),
                week.outages.length === 1 ? tr('outage') : tr('outages'),
                formatDuration(week.offline),
              )}
        </AnswerCell>
        <AnswerCell title={tr('Blocked')} value={<Figure>{formatNumber(blocked)}</Figure>}>
          {formatNumber(week.firewall)} {tr('by banIP')}
          {week.dns > 0 && tr(', {0} by AdGuard Home', formatNumber(week.dns_blocked))}
        </AnswerCell>
        <AnswerCell title={tr('New devices')} value={<Figure>{formatNumber(week.new_devices.length)}</Figure>}>
          {week.new_devices.length === 0 ? tr('Nothing new connected') : tr('Connected for the first time')}
        </AnswerCell>
      </Answer>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeading title={tr('Most data')} />
          <CardContent>
            {week.devices.length === 0 && <Empty>{tr('No device has used the internet yet.')}</Empty>}
            {week.devices.map((d) => (
              <InfoRow key={d.mac} label={name(d.mac)}>
                <a className="link tabular" href={href('clients', d.mac)}>
                  {formatBytes(d.down + d.up)}
                </a>
              </InfoRow>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeading title={tr('Internet outages')} />
          <CardContent>
            {week.outages.length === 0 && <Empty>{tr('None.')}</Empty>}
            {week.outages.slice(-10).map((o) => (
              <InfoRow key={o.start} label={when(o.start)}>
                {formatDuration((o.end ?? week.end) - o.start)}
              </InfoRow>
            ))}
            {week.quality !== null && (
              <InfoRow label={tr('Typical delay')}>
                {week.quality.ms === null ? '—' : `${formatNumber(week.quality.ms, 1)} ms`}, {formatPercent(week.quality.lost)}{' '}
                {tr('lost')}
              </InfoRow>
            )}
          </CardContent>
        </Card>
        {wifi && (
          <Card>
            <CardHeading title={tr('Wi-Fi health')} />
            <CardContent>
              {week.weak.length === 0 && <Empty>{tr('Every device had a good signal.')}</Empty>}
              {week.weak.map((d) => (
                <InfoRow key={d.mac} label={name(d.mac)}>
                  {tr('Weak,')} {String(d.signal)} dBm
                </InfoRow>
              ))}
              <InfoRow label={tr('Radar on a 5 GHz channel')}>
                {week.radar === 0 ? tr('None') : tr('{0} times', formatNumber(week.radar))}
              </InfoRow>
              <GoLink href={href('wifi-health')}>{tr('Wi-Fi Health')}</GoLink>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeading title={tr('Security')} />
          <CardContent>
            <InfoRow label={tr('Addresses banIP blocked for an attack')}>{formatNumber(week.attackers)}</InfoRow>
            <InfoRow label={tr('DNS lookups blocked')}>
              {week.dns === 0 ? tr('Not counted') : tr('{0} of {1}', formatNumber(week.dns_blocked), formatNumber(week.dns))}
            </InfoRow>
            {week.dns === 0 && (
              <p className="pb-2 text-xs text-muted-foreground">
                {tr(
                  'The router counts them when AdGuard Home was set up from its page here. One that you installed yourself keeps its numbers behind its own password.',
                )}
              </p>
            )}
            {week.new_devices.slice(-10).map((d) => (
              <InfoRow key={d.mac} label={tr('New: {0}', names.get(d.mac) ?? d.name)}>
                {when(d.at)}
              </InfoRow>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export function WeeklyReportPage(): ReactElement {
  const { data, error, loading, reload } = useLoad(load);
  // 0: the week so far
  const [picked, setPicked] = useState(0);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string>();
  const run = (task: () => Promise<void>): void => {
    setBusy(true);
    setFailed(undefined);
    task()
      .then(() => {
        setPicked(0);
        setAsking(false);
        reload();
      })
      .catch((err: unknown) => {
        setFailed(errorMessage(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const report = data?.report;
  const weeks = report === undefined ? [] : [...(report.week === null ? [] : [report.week]), ...report.reports];
  const week = weeks[picked];
  return (
    <>
      <PageHeader
        title={tr('Weekly Report')}
        description={tr('What your network did, week by week. The router keeps 12 weeks, and nothing leaves it.')}
        actions={
          report !== undefined && (
            <PowerSwitch
              name="Weekly Report"
              on={report.enabled}
              saved={report.enabled}
              disabled={busy}
              onChange={(on) => {
                run(() => setWeeklyReport(on));
              }}
            />
          )
        }
      />
      <div className="flex flex-col gap-4">
        {failed !== undefined && (
          <Alert variant="destructive">
            <AlertTitle>{tr('That didn’t work')}</AlertTitle>
            <AlertDescription>{failed}</AlertDescription>
          </Alert>
        )}
        {error !== undefined && data === undefined ? (
          <LoadError error={error} retry={reload} />
        ) : loading || data === undefined ? (
          <FormSkeleton />
        ) : week === undefined ? (
          <Card>
            <CardContent>
              <Empty>{tr('Weekly Report is off. Turn it on, and the first week shows here at once.')}</Empty>
            </CardContent>
          </Card>
        ) : (
          <>
            <div role="group" aria-label={tr('Week')} className="flex flex-wrap gap-2">
              {weeks.map((w, i) => (
                <Button
                  key={w.start}
                  size="sm"
                  variant={i === picked ? 'default' : 'outline'}
                  aria-pressed={i === picked}
                  onClick={() => {
                    setPicked(i);
                  }}
                >
                  {i === 0 && report?.week !== null ? tr('This week') : weekLabel(w)}
                </Button>
              ))}
            </div>
            {report?.week === null && (
              <Alert variant="info">
                <AlertTitle>{tr('This week is not counted')}</AlertTitle>
                <AlertDescription>
                  {tr('Weekly Report is off. These are the weeks from before. Turn it on to see this week.')}
                </AlertDescription>
              </Alert>
            )}
            <WeekCards week={week} before={weeks[picked + 1]} names={data.names} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <GoLink href={href('notifications')}>{tr('Get it on your phone every Monday')}</GoLink>
              {asking ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm">{tr('Delete all weeks?')}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAsking(false);
                    }}
                  >
                    {tr('Cancel')}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => {
                      run(clearWeeklyReport);
                    }}
                  >
                    {tr('Delete')}
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setAsking(true);
                  }}
                >
                  {tr('Delete the reports')}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
