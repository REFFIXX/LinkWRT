import { tr, trNodes } from '@/lib/i18n';
// The Logs page: one log at a time under its tab, newest at the bottom and
// followed live every 5 s, with a filter, the number of lines and a
// download; then what gets logged. Debug counters, the snapshot and the
// memory error checker are switches on that card.
import {
  BugOffIcon,
  ChevronRightIcon,
  DownloadIcon,
  PauseIcon,
  PlayIcon,
  SatelliteDishIcon,
  SearchIcon,
  ServerOffIcon,
  ShieldCheckIcon,
  ShieldOffIcon,
  WifiOffIcon,
} from 'lucide-react';
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Note } from '@/components/note';
import { PageHeader } from '@/components/layout/page-header';
import { LoadError } from '@/components/page-states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { usePoll } from '@/hooks/use-poll';
import { formatBytes } from '@/lib/format';
import { href, tabFrom, tabHref, useSubPath } from '@/lib/router';
import { loadLogEvents, loadLogSettings, loadLogStatus } from '../firewall-log/api';
import { getLogStatus, type LogKind, type LogStatus, readLog } from './api';
import { LogSettingsCard } from './settings';

type LogTab = LogKind | 'firewall';

const kinds: { id: LogTab; label: string; title: string }[] = [
  {
    id: 'system',
    label: 'System',
    get title(): string {
      return tr('System log');
    },
  },
  {
    id: 'kernel',
    label: 'Kernel',
    get title(): string {
      return tr('Kernel log');
    },
  },
  {
    id: 'wifi',
    get label(): string {
      return tr('Wi-Fi');
    },
    get title(): string {
      return tr('Wi-Fi log');
    },
  },
  {
    id: 'radar',
    label: 'Radar',
    get title(): string {
      return tr('Radar log');
    },
  },
  {
    id: 'debug',
    get label(): string {
      return tr('Debug');
    },
    get title(): string {
      return tr('Debug log');
    },
  },
  {
    id: 'dns',
    label: 'DNS',
    get title(): string {
      return tr('DNS log');
    },
  },
  {
    id: 'banip',
    label: 'banIP',
    get title(): string {
      return tr('banIP log');
    },
  },
  {
    id: 'firewall',
    label: 'Firewall',
    get title(): string {
      return tr('Firewall dropped connections');
    },
  },
  {
    id: 'crash',
    get label(): string {
      return tr('Crashes');
    },
    get title(): string {
      return tr('Crash reports');
    },
  },
];

const placeholders: Record<LogKind, string> = {
  system: 'Filter, e.g. hostapd or error',
  kernel: 'Filter, e.g. hostapd or error',
  wifi: 'Filter, e.g. a device name or NO TX',
  radar: 'Filter, e.g. RADAR-DETECTED or CAC',
  debug: 'Filter, e.g. snapshot, cake or RESTART',
  dns: 'Filter, e.g. slow, a device or a site',
  banip: 'Filter, e.g. failed, a list or err',
  crash: 'Filter, e.g. Oops, KFENCE or mt76',
};

function severity(line: string): 'error' | 'warning' | undefined {
  if (/\.(err|crit|alert|emerg)\b|\berror\b|\bfailed\b|BUG:|Oops|Kernel panic/i.test(line)) return 'error';
  if (/\.warn\b|\bwarning\b|WARNING:|RADAR-DETECTED/i.test(line)) return 'warning';
  return undefined;
}

function debugOn(status: LogStatus | undefined): boolean {
  return status?.counters === true || status?.snapshot === true;
}

// where the log shown comes from, for the line above it
function source(kind: LogKind, status: LogStatus | undefined): string {
  if (status === undefined) return '';
  if (kind === 'wifi' && !status.wifi) return 'off';
  if (kind === 'debug' && !debugOn(status)) return 'off';
  if (kind === 'dns' && status.dns !== true) return 'off';
  if (kind === 'radar') {
    if (status.radar === false) return 'off';
    const bytes = status.radar_bytes ?? null;
    return tr('kept across restarts{0}', bytes === null ? '' : tr(', {0} saved', formatBytes(bytes)));
  }
  if (kind === 'banip')
    return tr(
      'banIP’s runs{0}. What it blocked is on the banIP page',
      status.persist ? tr(', kept across restarts') : tr(', since the last restart'),
    );
  if (kind === 'crash') {
    if (status.kfence_active === false) return tr('crashes, kept until the router loses power (the memory error checker is off)');
    return tr(
      'crashes, kept until the router loses power, and memory errors {0}',
      status.persist ? tr('with the saved logs') : tr('since the last restart'),
    );
  }
  const bytes =
    kind === 'wifi'
      ? status.wifi_bytes
      : kind === 'debug'
        ? (status.debug_bytes ?? null)
        : kind === 'dns'
          ? (status.dns_bytes ?? null)
          : status.system_bytes;
  if (status.persist) return tr('kept across restarts{0}', bytes === null ? '' : tr(', {0} saved', formatBytes(bytes)));
  return tr('since the last restart');
}

/** Why the log shown is quiet, and where to turn it on. */
function OffNote({ kind, status, empty }: { kind: LogKind; status: LogStatus | undefined; empty: boolean }): ReactElement | null {
  if (kind === 'wifi' && status?.wifi === false) {
    return (
      <Note tone="info" icon={<WifiOffIcon />} title={tr('The Wi-Fi log is off')}>
        {tr('Turn it on under What gets logged, below. Older lines are still shown.')}
      </Note>
    );
  }
  if (kind === 'radar' && status?.radar === false) {
    return (
      <Note tone="info" icon={<SatelliteDishIcon />} title={tr('The radar log is off')}>
        {tr('Turn it on under What gets logged, below. Older lines are still shown.')}
      </Note>
    );
  }
  if (kind === 'debug' && status !== undefined && !debugOn(status)) {
    return (
      <Note tone="info" icon={<BugOffIcon />} title={tr('The debug log is off')}>
        {tr(
          'To track down a dropout, turn on its counters or its snapshot under What gets logged, below. Older lines are still shown.',
        )}
      </Note>
    );
  }
  if (kind === 'dns' && status !== undefined && status.dns !== true) {
    return (
      <Note tone="info" icon={<ServerOffIcon />} title={tr('The DNS log is off')}>
        {tr('To track down slow pages or apps, turn it on under What gets logged, below. Older lines are still shown.')}
      </Note>
    );
  }
  if (kind === 'crash') {
    return (
      <div className="flex flex-col gap-3">
        {empty && (
          <Note tone="success" icon={<ShieldCheckIcon />} title={tr('No crash reports')}>
            {tr(
              'If the kernel crashes, its last lines show here after the restart, until the router loses power. Memory errors that the checker (KFENCE) catches show here too, when it’s on.',
            )}
          </Note>
        )}
        {status?.kfence_active === false && (
          <Note tone="info" icon={<ShieldOffIcon />} title={tr('The memory error checker is off')}>
            {tr(
              'To track down a crash, turn it on under What gets logged, below. The kernel then reports memory it misuses here, with the code that did it. Crashes are kept either way.',
            )}
          </Note>
        )}
      </div>
    );
  }
  return null;
}

function FirewallEventsTab(): ReactElement {
  const { data, error, refresh } = usePoll(async () => {
    const [status, settings, events] = await Promise.all([
      loadLogStatus().catch(() => undefined),
      loadLogSettings().catch(() => null),
      loadLogEvents({ verdict: 'all', protocol: 'all', search: '' }),
    ]);
    return { status, settings, events };
  }, 10_000);
  const rows = data?.events.rows ?? [];
  const uninstalled = data?.status?.installed === false;
  const disabled = data?.settings !== null && data?.settings !== undefined && !data.settings.enabled;
  return (
    <CardContent className="flex flex-col gap-4 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{tr('Firewall dropped connections')}</h2>
          <p className="text-sm text-muted-foreground">
            {tr('Recent probes from the internet. The Firewall Log page has country flags, filters and MaxMind settings.')}
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <a href={href('firewall-log')}>
            {tr('Open Firewall Log')} <ChevronRightIcon />
          </a>
        </Button>
      </div>
      {error !== undefined && data === undefined ? (
        <LoadError error={error} retry={refresh} />
      ) : data === undefined ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tr('Loading recent firewall events…')}
        </div>
      ) : uninstalled ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tr('Firewall Log is not installed in this image.')}
        </div>
      ) : disabled ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tr('Firewall Log is off. Turn it on from the Firewall Log page to record inbound probes.')}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tr('No firewall events logged yet.')}
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-lg border lg:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">{tr('Time')}</TableHead>
                  <TableHead>{tr('Verdict')}</TableHead>
                  <TableHead>{tr('Source')}</TableHead>
                  <TableHead>{tr('Port / Proto')}</TableHead>
                  <TableHead className="pr-4">{tr('Country')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, 50).map((row, idx) => (
                  <TableRow key={`${row.time}-${row.source}-${String(row.port)}-${String(idx)}`}>
                    <TableCell className="pl-4 font-mono text-xs whitespace-nowrap text-muted-foreground tabular">
                      {row.time}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={row.verdict === 'blocked' ? 'destructive' : row.verdict === 'allowed' ? 'success' : 'secondary'}
                      >
                        {row.verdict}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.source}</TableCell>
                    <TableCell className="font-mono text-xs tabular">
                      {row.port} / {row.protocol}
                    </TableCell>
                    <TableCell className="pr-4 text-xs text-muted-foreground">
                      {row.country !== '' ? row.country : row.country_code !== '' ? row.country_code : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y rounded-lg border lg:hidden">
            {rows.slice(0, 50).map((row, idx) => (
              <li key={`${row.time}-${row.source}-${String(row.port)}-${String(idx)}`} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs">{row.source}</span>
                  <Badge
                    variant={row.verdict === 'blocked' ? 'destructive' : row.verdict === 'allowed' ? 'success' : 'secondary'}
                  >
                    {row.verdict}
                  </Badge>
                </div>
                <span className="font-mono text-xs text-muted-foreground tabular">
                  {row.time} · {row.port}/{row.protocol}
                  {row.country !== '' ? ` · ${row.country}` : row.country_code !== '' ? ` · ${row.country_code}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </CardContent>
  );
}

export function LogsPage(): ReactElement {
  // the log shown is in the address (#/logs/radar), so a link or the menu's search opens its tab
  const tab = tabFrom(useSubPath(), kinds, 'system');
  const kind: LogKind = tab === 'firewall' ? 'system' : tab;
  const setKind = (k: LogTab): void => {
    window.location.hash = tabHref('logs', k, 'system');
  };
  const [lines, setLines] = useState('500');
  const [query, setQuery] = useState('');
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLPreElement>(null);

  const { data, error, refresh } = usePoll(
    () => (tab === 'firewall' ? Promise.resolve({ lines: [], truncated: false }) : readLog(kind, Number(lines))),
    5000,
    `${tab}:${lines}`,
    tab !== 'firewall' && follow,
  );
  const { data: status, refresh: refreshStatus } = usePoll(getLogStatus, 15_000);
  const parsedLines = useMemo(
    () =>
      (data?.lines ?? []).map((text) => {
        const s = severity(text);
        const cls =
          s === 'error'
            ? 'whitespace-pre-wrap text-destructive [content-visibility:auto] [contain-intrinsic-size:auto_1.25rem]'
            : s === 'warning'
              ? 'whitespace-pre-wrap text-warning [content-visibility:auto] [contain-intrinsic-size:auto_1.25rem]'
              : 'whitespace-pre-wrap [content-visibility:auto] [contain-intrinsic-size:auto_1.25rem]';
        return { text, cls };
      }),
    [data],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q === '' ? parsedLines : parsedLines.filter((item) => item.text.toLowerCase().includes(q));
  }, [parsedLines, query]);

  useEffect(() => {
    if (follow && box.current !== null) box.current.scrollTop = box.current.scrollHeight;
  }, [shown, follow]);

  const download = (): void => {
    const url = URL.createObjectURL(new Blob([`${(data?.lines ?? []).join('\n')}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${kind}-log-${new Date().toISOString().slice(0, 19).replaceAll(':', '')}.txt`;
    a.click();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  };

  const where = source(kind, status);
  const reports = (status?.crash_reports ?? 0) + (status?.memory_reports ?? 0);
  const onApplied = useCallback(() => {
    refreshStatus();
    refresh();
  }, [refreshStatus, refresh]);
  const title = kinds.find((k) => k.id === tab)?.title ?? tr('Log');

  return (
    <>
      <PageHeader title={tr('Logs')} description={tr('What the router has logged, newest at the bottom, updated live.')} />
      <div className="flex flex-col gap-4">
        <Card className="gap-0 pt-4 pb-5">
          <div className="px-5">
            <Tabs
              label={tr('Log')}
              prefix="logs"
              value={tab}
              onChange={setKind}
              items={kinds.map((k) => ({
                id: k.id,
                label:
                  k.id === 'crash' && reports > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      {k.label}
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive-subtle px-1.5 text-xs font-medium text-destructive tabular">
                        {String(reports)}
                        <span className="sr-only"> {tr('reports')}</span>
                      </span>
                    </span>
                  ) : (
                    k.label
                  ),
              }))}
            />
          </div>
          {tab === 'firewall' ? (
            <TabPanel prefix="logs" id="firewall" value={tab}>
              <FirewallEventsTab />
            </TabPanel>
          ) : (
            <TabPanel prefix="logs" id={kind} value={kind}>
              <CardContent className="flex flex-col gap-4 pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 className="text-base font-semibold">{title}</h2>
                  <p className="text-sm text-muted-foreground tabular">
                    {data === undefined
                      ? tr('Loading…')
                      : tr(
                          '{0} of {1} lines{2}{3}',
                          String(shown.length),
                          String(data.lines.length),
                          data.truncated === true ? tr(', the newest that fit in one reply') : '',
                          where === '' ? '' : `, ${where}`,
                        )}
                  </p>
                </div>
                <OffNote kind={kind} status={status} empty={data?.lines.length === 0} />
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-0 flex-1 basis-56">
                    <SearchIcon
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                    <Input
                      aria-label={tr('Filter lines')}
                      placeholder={placeholders[kind]}
                      className="pl-9"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                      }}
                    />
                  </div>
                  <Select value={lines} onValueChange={setLines}>
                    <SelectTrigger className="w-40" aria-label={tr('Lines')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['200', '500', '2000', '5000'].map((n) => (
                        <SelectItem key={n} value={n}>
                          {trNodes('Last {0} lines', n)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    aria-pressed={!follow}
                    onClick={() => {
                      setFollow((f) => !f);
                    }}
                  >
                    {follow ? <PauseIcon /> : <PlayIcon />}
                    {follow ? tr('Pause') : tr('Follow')}
                  </Button>
                  <Button variant="outline" onClick={download} disabled={data === undefined}>
                    <DownloadIcon /> Download
                  </Button>
                </div>
                {error !== undefined && data === undefined ? (
                  <LoadError error={error} retry={refresh} />
                ) : (
                  <pre
                    ref={box}
                    aria-label={`${title}, ${String(shown.length)} lines`}
                    className="h-[60vh] overflow-auto rounded-lg border bg-background p-3 font-mono text-xs leading-relaxed"
                  >
                    {shown.map((item, i) => (
                      <div key={i} className={item.cls}>
                        {item.text}
                      </div>
                    ))}
                    {data !== undefined && shown.length === 0 && (
                      <div className="text-muted-foreground">
                        {data.lines.length === 0 ? 'Nothing logged yet.' : 'No lines match the filter.'}
                      </div>
                    )}
                  </pre>
                )}
              </CardContent>
            </TabPanel>
          )}
        </Card>
        <LogSettingsCard onApplied={onApplied} />
      </div>
    </>
  );
}
