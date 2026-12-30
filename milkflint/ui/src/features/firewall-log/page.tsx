import { tr } from '@/lib/i18n';
// Firewall log: the watch from luci-app-log-viewer, shown here instead of in
// LuCI. On for a new install. Verdict mode logs only what the firewall is
// about to drop. Countries come from the database in the image until the
// router has downloaded a newer one. LinkUI has a log of its own (firewall-log.uc).
import { GlobeIcon, InfoIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactElement, useCallback, useEffect, useState } from 'react';
import { ApplyStatus } from '@/components/apply-status';
import { CardHeading } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/layout/page-header';
import { MoreSettings } from '@/components/more-settings';
import { Note } from '@/components/note';
import { FormSkeleton, LoadError } from '@/components/page-states';
import { SaveBar } from '@/components/save-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApply } from '@/hooks/use-apply';
import { useLoad } from '@/hooks/use-load';
import { usePoll } from '@/hooks/use-poll';
import { errorMessage } from '@/lib/utils';
import {
  type EventQuery,
  type FirewallLogRow,
  type FirewallLogSettings,
  type FirewallLogStatus,
  loadLogEvents,
  loadLogSettings,
  loadLogStatus,
  syncLog,
  toChanges,
} from './api';
import { abuseUrl, flagSrc } from './place';

const verdicts = [
  {
    value: 'blocked',
    get label(): string {
      return tr('Blocked');
    },
  },
  {
    value: 'probe',
    get label(): string {
      return tr('Probe');
    },
  },
  {
    value: 'allowed',
    get label(): string {
      return tr('Allowed');
    },
  },
  {
    value: 'other',
    get label(): string {
      return tr('Other');
    },
  },
  {
    value: 'all',
    get label(): string {
      return tr('All');
    },
  },
] as const;

const protocols = [
  {
    value: 'all',
    get label(): string {
      return tr('Any protocol');
    },
  },
  { value: 'tcp', label: 'TCP' },
  { value: 'udp', label: 'UDP' },
  { value: 'icmp', label: 'ICMP' },
] as const;

const verdictLabel: Record<FirewallLogRow['verdict'], string> = {
  blocked: 'Blocked',
  probe: 'Probe',
  allowed: 'Allowed',
  other: 'Other',
};

function same(a: FirewallLogSettings, b: FirewallLogSettings): boolean {
  return a.enabled === b.enabled && a.mode === b.mode && a.ipv6 === b.ipv6 && a.other === b.other && a.geoAuto === b.geoAuto;
}

function place(row: FirewallLogRow): string {
  if (row.country !== '') return row.country_code === '' ? row.country : `${row.country} (${row.country_code})`;
  return row.country_code;
}

function CountryMark({ row }: { row: FirewallLogRow }): ReactElement {
  const code = row.country_code.trim().toLowerCase();
  const src = flagSrc(code);
  const label = place(row);
  return (
    <span className="inline-flex items-center gap-2">
      {src !== undefined ? (
        <img src={src} alt="" width={20} height={15} className="h-[15px] w-5 shrink-0 rounded-[2px] object-cover" />
      ) : code !== '' ? (
        <span className="inline-flex h-[15px] min-w-5 items-center justify-center rounded-[2px] bg-muted px-1 text-xs leading-none font-medium uppercase">
          {code}
        </span>
      ) : null}
      <span>{label === '' ? '–' : label}</span>
    </span>
  );
}

function AbuseLink({ ip }: { ip: string }): ReactElement {
  const url = abuseUrl(ip);
  if (url === undefined) return <span className="text-muted-foreground">–</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="text-sm underline-offset-4 hover:underline"
      title={tr('Opening this shares the address with AbuseIPDB.')}
    >
      {tr('Look up')}
    </a>
  );
}

function RowCells({ row }: { row: FirewallLogRow }): ReactElement {
  return (
    <>
      <TableCell className="pl-5 whitespace-nowrap tabular">{row.time === '' ? tr('Recent') : row.time}</TableCell>
      <TableCell>{verdictLabel[row.verdict]}</TableCell>
      <TableCell className="font-mono text-xs">{row.source === '' ? '–' : row.source}</TableCell>
      <TableCell className="text-muted-foreground">
        <CountryMark row={row} />
      </TableCell>
      <TableCell className="tabular">{row.port === 0 ? '–' : String(row.port)}</TableCell>
      <TableCell>{row.protocol === '' ? '–' : row.protocol}</TableCell>
      <TableCell className="pr-5">
        <AbuseLink ip={row.source} />
      </TableCell>
    </>
  );
}

function Events({ enabled, status }: { enabled: boolean; status: FirewallLogStatus | undefined }): ReactElement {
  const [verdict, setVerdict] = useState<EventQuery['verdict']>('blocked');
  const [protocol, setProtocol] = useState<EventQuery['protocol']>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [search]);

  const events = usePoll(
    () => loadLogEvents({ verdict, protocol, search: query }),
    enabled ? 5000 : 60_000,
    `${enabled ? 'on' : 'off'}|${verdict}|${protocol}|${query}`,
  );
  const rows = events.data?.rows ?? [];
  const total = events.data?.total;

  return (
    <Card className="pb-0">
      <CardHeading
        title={tr('Recent connections')}
        description={tr('Newest first.')}
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              events.refresh();
            }}
          >
            <RefreshCwIcon /> {tr('Refresh')}
          </Button>
        }
      />
      <CardContent className="flex flex-col gap-3 border-t py-4">
        <div className="grid gap-3 sm:grid-cols-[10rem_10rem_1fr]">
          <Select
            value={verdict}
            onValueChange={(value) => {
              if (value === 'blocked' || value === 'probe' || value === 'allowed' || value === 'other' || value === 'all')
                setVerdict(value);
            }}
          >
            <SelectTrigger aria-label={tr('Verdict')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {verdicts
                .filter((item) => status?.own !== true || (item.value !== 'probe' && item.value !== 'allowed'))
                .map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <Select
            value={protocol}
            onValueChange={(value) => {
              if (value === 'all' || value === 'tcp' || value === 'udp' || value === 'icmp') setProtocol(value);
            }}
          >
            <SelectTrigger aria-label={tr('Protocol')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {protocols.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={search}
            placeholder={tr('Address or port')}
            aria-label={tr('Search the log')}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
        </div>
        {status !== undefined && (
          <Note tone="info" icon={<GlobeIcon />}>
            {status.geoip
              ? tr('Country names come from the database on this router.')
              : tr('Country stays blank until a country database is downloaded.')}{' '}
            {tr('Opening a lookup shares that one address with AbuseIPDB. Nothing is sent until you press Look up.')}{' '}
            {status.own
              ? tr('Live Traffic, under Top countries, keeps the country database up to date.')
              : tr('The country database updates about once a month. To update it now, use banIP, under Countries.')}
          </Note>
        )}
        {status?.geo_stale === true && (
          <Note tone="info" icon={<InfoIcon />}>
            The country database is more than 45 days old. Download it again from{' '}
            {status.own ? tr('Live Traffic, under Top countries') : tr('banIP, under Countries')}.
          </Note>
        )}
      </CardContent>
      {rows.length === 0 ? (
        <CardContent className="border-t py-5">
          <p
            className={
              events.error !== undefined && events.data === undefined
                ? 'text-sm text-destructive'
                : 'text-sm text-muted-foreground'
            }
          >
            {events.error !== undefined && events.data === undefined
              ? tr('Couldn’t load firewall log events: {0}', errorMessage(events.error))
              : events.data === undefined
                ? tr('Asking the router…')
                : enabled
                  ? tr('Nothing matched. Dropped connections show up here.')
                  : tr('Logging is off, so this list stays empty.')}
          </p>
        </CardContent>
      ) : (
        <>
          <p className="px-5 pb-2 text-xs text-muted-foreground">
            {tr('Showing')} {String(rows.length)}
            {total !== undefined && total > rows.length ? tr(' of {0}', String(total)) : ''}.
          </p>
          <div className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">{tr('Time')}</TableHead>
                  <TableHead>{tr('Verdict')}</TableHead>
                  <TableHead>{tr('Source')}</TableHead>
                  <TableHead>{tr('Country')}</TableHead>
                  <TableHead>Port</TableHead>
                  <TableHead>{tr('Protocol')}</TableHead>
                  <TableHead className="pr-5">AbuseIPDB</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, i) => (
                  <TableRow key={`${row.time}-${row.source}-${String(row.port)}-${String(i)}`}>
                    <RowCells row={row} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y border-t lg:hidden">
            {rows.map((row, i) => (
              <li key={`${row.time}-${row.source}-${String(row.port)}-${String(i)}`} className="flex flex-col gap-1 px-5 py-3">
                <span className="text-sm font-medium">{verdictLabel[row.verdict]}</span>
                <span className="font-mono text-xs break-all">{row.source === '' ? tr('Unknown source') : row.source}</span>
                <span className="text-xs text-muted-foreground">
                  <CountryMark row={row} />
                  {' · '}
                  {row.protocol === '' ? '–' : row.protocol} port {row.port === 0 ? '–' : String(row.port)}
                </span>
                <AbuseLink ip={row.source} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

export function FirewallLogPage(): ReactElement {
  const { data, error, loading, reload } = useLoad(loadLogSettings);
  const status = usePoll(loadLogStatus, 8000);
  const [edit, setEdit] = useState<FirewallLogSettings>();
  const refreshStatus = status.refresh;
  const onApplied = useCallback(() => {
    setEdit(undefined);
    reload();
    refreshStatus();
  }, [reload, refreshStatus]);
  const { state, apply } = useApply(onApplied);
  const form = edit ?? data ?? undefined;
  const set = <K extends keyof FirewallLogSettings>(key: K, value: FirewallLogSettings[K]): void => {
    if (form === undefined) return;
    setEdit({ ...form, [key]: value });
  };
  const dirty = form !== undefined && data !== undefined && data !== null && !same(form, data);
  const option = (name: string): string =>
    form?.own === true ? `milkflint.firewalllog.${name}` : `infra-port-watch.main.${name}`;
  const unusual = form === undefined ? undefined : form.other ? 'Also logging other dropped ports' : 'Only the watched ports';

  return (
    <>
      <div className="flex flex-col gap-4">
        <PageHeader title={tr('Firewall Log')} description={tr('What the firewall dropped from the internet.')} />
        <ApplyStatus state={state} />
        {loading ? (
          <FormSkeleton />
        ) : error !== undefined || data === undefined ? (
          <LoadError error={error ?? new Error(tr('The firewall log did not load.'))} retry={reload} />
        ) : data === null ? (
          <Note tone="info" icon={<InfoIcon />}>
            {tr('Firewall logging is not installed on this router.')}
          </Note>
        ) : (
          form !== undefined && (
            <>
              <Card>
                <CardHeading
                  title={tr('Logging')}
                  description={tr('Logging does not change what the firewall allows or drops.')}
                />
                <CardContent className="flex flex-col gap-4">
                  <div className="flex items-center gap-2">
                    {data.enabled ? <Badge variant="success">{tr('On')}</Badge> : <Badge variant="secondary">{tr('Off')}</Badge>}
                    {status.data?.rules === true && data.enabled && (
                      <Badge variant="secondary">{tr('Rules in the firewall')}</Badge>
                    )}
                  </div>
                  <Field
                    id="fwlog-enabled"
                    label={tr('Log dropped connections')}
                    {...explain(
                      'Shows what the firewall drops from the internet, here and as blocked probes on Live Traffic. The lines are kept in memory.',
                      [option('enabled')],
                    )}
                  >
                    <Switch
                      id="fwlog-enabled"
                      checked={form.enabled}
                      onCheckedChange={(on) => {
                        set('enabled', on);
                      }}
                    />
                  </Field>
                  {form.own !== true && (
                    <Field
                      id="fwlog-mode"
                      label={tr('What gets logged')}
                      {...explain(
                        'Verdict logs a packet only after your rules have dropped it. Probe also logs packets that a rule will allow, and marks those rows Probe. Keep Verdict.',
                        ['infra-port-watch.main.mode'],
                      )}
                    >
                      <Select
                        value={form.mode}
                        onValueChange={(value) => {
                          if (value === 'verdict' || value === 'probe') set('mode', value);
                        }}
                      >
                        <SelectTrigger id="fwlog-mode" className="w-full sm:w-64">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="verdict">{tr('Verdict: only drops')}</SelectItem>
                          <SelectItem value="probe">{tr('Probe: every match')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                  {data.enabled && status.data !== undefined && !status.data.zone_found && !status.data.rules && (
                    <Note tone="warning" icon={<TriangleAlertIcon />}>
                      {tr(
                        'The WAN zone was not found, so nothing is logged. Check the firewall’s WAN zone, then save this page again.',
                      )}
                    </Note>
                  )}
                  <MoreSettings summary={unusual}>
                    <Field
                      id="fwlog-ipv6"
                      label={tr('Include IPv6')}
                      {...explain('Logs IPv6 as well as IPv4. Leave this on.', [option('ipv6')])}
                    >
                      <Switch
                        id="fwlog-ipv6"
                        checked={form.ipv6}
                        onCheckedChange={(on) => {
                          set('ipv6', on);
                        }}
                      />
                    </Field>
                    <Field
                      id="fwlog-other"
                      label={tr('Other dropped ports')}
                      {...explain(
                        'Also logs drops on ports outside the watch list. Leave this off, because it fills the page quickly.',
                        [option('log_other_ports')],
                      )}
                    >
                      <Switch
                        id="fwlog-other"
                        checked={form.other}
                        onCheckedChange={(on) => {
                          set('other', on);
                        }}
                      />
                    </Field>
                    {form.own !== true && (
                      <Field
                        id="fwlog-geo"
                        label={tr('Update the country database')}
                        {...explain(
                          'Downloads a new database about once a month, from GitHub, or from MaxMind when a key is saved under banIP. When off, countries come from the database in the firmware.',
                          ['milkflint.geoip.auto'],
                        )}
                      >
                        <Switch
                          id="fwlog-geo"
                          checked={form.geoAuto}
                          onCheckedChange={(on) => {
                            set('geoAuto', on);
                          }}
                        />
                      </Field>
                    )}
                    {status.data !== undefined && status.data.port_count > 0 && (
                      <p className="text-sm text-muted-foreground">
                        {tr('Watching')} {String(status.data.port_count)} {tr('common ports.')}
                      </p>
                    )}
                  </MoreSettings>
                </CardContent>
              </Card>
              <Events enabled={data.enabled} status={status.data} />
            </>
          )
        )}
      </div>
      <SaveBar
        visible={dirty}
        busy={state.phase === 'applying'}
        invalid={false}
        onSave={() => {
          if (form !== undefined)
            void apply(toChanges(form), {
              after: syncLog,
            });
        }}
        onRevert={() => {
          setEdit(undefined);
        }}
      />
    </>
  );
}
