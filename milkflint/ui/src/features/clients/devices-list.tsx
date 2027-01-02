// The devices as a table on a wide screen and a card each on a phone, with
// the same facts and the same action: a click on a row (or its edit button)
// opens the device's side sheet; on a phone, its edit button.
import { ArrowDownIcon, ArrowUpIcon, CableIcon, MonitorSmartphoneIcon, PinIcon, SquarePenIcon, WifiIcon } from 'lucide-react';
import type { MouseEvent, ReactElement } from 'react';
import { SignalReading } from '@/components/charts/signal-bars';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatBitrate, formatDuration } from '@/lib/format';
import { href } from '@/lib/router';
import { cn } from '@/lib/utils';
import { rowClick } from '../firewall/forms';
import { RowButton } from '../firewall/table-parts';
import type { Device } from './api';
import { DEVICE_ICONS } from './icons';
import { connectionText, deviceLabel, placeLabel, portText, reservedIp, seenText } from './model';
import { nextSort, type Sort, type SortKey } from './order';
import { displaySpeed } from './speed';

const SORT_HEADS: readonly { label: string; sortKey: SortKey; right?: boolean }[] = [
  { label: 'Connection', sortKey: 'connection' },
  { label: 'Signal', sortKey: 'signal' },
  { label: 'Speed', sortKey: 'speed', right: true },
  { label: 'Connected', sortKey: 'connected', right: true },
];

function SortButton({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  sort: Sort;
  onSort: (sort: Sort) => void;
}): ReactElement {
  const active = sort.key === sortKey;
  const Arrow = sort.desc ? ArrowDownIcon : ArrowUpIcon;
  return (
    <button
      type="button"
      title={`Sort by ${label === 'IP address' ? label : label.toLowerCase()}`}
      onClick={() => {
        onSort(nextSort(sort, sortKey));
      }}
      className={cn(
        'inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-sm hover:text-foreground',
        active && 'text-foreground',
      )}
    >
      {label}
      {active && <Arrow className="size-3" aria-hidden="true" />}
    </button>
  );
}

const ariaSort = (sort: Sort, ...keys: SortKey[]): 'ascending' | 'descending' | undefined =>
  !keys.includes(sort.key) ? undefined : sort.desc ? 'descending' : 'ascending';

/** The column heads; the first column holds the name and the address, so it has a button for each. */
function SortRow({ sort, onSort }: { sort: Sort; onSort: (sort: Sort) => void }): ReactElement {
  const head = 'h-9 px-3 font-medium whitespace-nowrap';
  return (
    <tr className="text-left text-xs text-muted-foreground">
      <th scope="col" className={cn(head, 'pl-5')} aria-sort={ariaSort(sort, 'name', 'address')}>
        <span className="inline-flex items-center gap-4">
          <SortButton label="Name" sortKey="name" sort={sort} onSort={onSort} />
          <SortButton label="IP address" sortKey="address" sort={sort} onSort={onSort} />
        </span>
      </th>
      {SORT_HEADS.map((h) => (
        <th
          key={h.sortKey}
          scope="col"
          className={cn(head, h.right === true && 'text-right')}
          aria-sort={ariaSort(sort, h.sortKey)}
        >
          <SortButton label={h.label} sortKey={h.sortKey} sort={sort} onSort={onSort} />
        </th>
      ))}
      <th scope="col" className={cn(head, 'w-14 pr-4')}>
        <span className="sr-only">Edit</span>
      </th>
    </tr>
  );
}

function KindIcon({ d }: { d: Device }): ReactElement {
  const picked = d.icon === undefined ? undefined : DEVICE_ICONS[d.icon];
  const Icon =
    picked !== undefined ? picked.icon : d.wifi !== undefined ? WifiIcon : d.online ? CableIcon : MonitorSmartphoneIcon;
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

/** Its name (or that it has none) and whether its address is reserved. */
function Name({ d }: { d: Device }): ReactElement {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <a
        href={href('clients', d.mac)}
        className={cn(
          'truncate font-medium underline-offset-4 hover:underline',
          d.name === undefined && 'font-normal text-muted-foreground',
        )}
      >
        {deviceLabel(d.name)}
      </a>
      {reservedIp(d.reservation) !== undefined && (
        <Badge variant="secondary" className="h-5 gap-1 px-2 font-normal">
          <PinIcon /> Reserved
        </Badge>
      )}
    </span>
  );
}

/** Online on Wi-Fi or a cable, or offline, in words with a dot. */
function Connection({ d, vlanLabels }: { d: Device; vlanLabels?: Readonly<Record<string, string>> | undefined }): ReactElement {
  const port = portText(d.wired?.name, placeLabel(d.network, vlanLabels));
  const seen = seenText(d.seen);
  return (
    <span className={cn('flex min-w-0 items-center gap-2', !d.online && 'text-muted-foreground')}>
      <span
        aria-hidden="true"
        className={cn('size-2 shrink-0 rounded-full', d.online ? 'bg-success' : 'border border-muted-foreground')}
      />
      <span
        className="wrap-anywhere lg:truncate"
        title={port === undefined ? undefined : 'The port it is in, or that the switch before it is in'}
      >
        {connectionText(d, vlanLabels)}
        {seen !== undefined && (
          // a narrow table keeps its room for the names
          <span className="lg:max-xl:block">
            <span className="lg:max-xl:hidden"> · </span>seen {seen}
          </span>
        )}
      </span>
    </span>
  );
}

function Address({ d }: { d: Device }): ReactElement {
  return (
    <span className="text-xs break-all text-muted-foreground">
      {d.ip === undefined ? 'no address' : <span className="font-mono">{d.ip}</span>} · <span className="font-mono">{d.mac}</span>
    </span>
  );
}

function Speed({ d }: { d: Device }): ReactElement {
  const linkRate = d.wifi?.rate ?? d.wired?.rate;
  const shown = displaySpeed({ down: d.down, up: d.up, linkRate, formatBitrate });
  if (shown === undefined) return <span className="text-muted-foreground">—</span>;
  const link = linkRate !== undefined && (
    <span
      className="text-xs whitespace-nowrap text-muted-foreground tabular"
      title={d.wired === undefined ? 'The speed of its Wi-Fi link' : 'The speed of its cable, or of the switch it is behind'}
    >
      Link {formatBitrate(linkRate)}
    </span>
  );
  if (!shown.live) return <>{link}</>;
  return (
    <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2 md:flex-col md:items-end">
      <span className="whitespace-nowrap tabular" title="What it uses now">
        {shown.text}
      </span>
      {link}
    </span>
  );
}

export function DevicesList({
  devices,
  vlanLabels,
  busy,
  sort,
  onSort,
  onEdit,
}: {
  devices: readonly Device[];
  vlanLabels?: Readonly<Record<string, string>> | undefined;
  busy: boolean;
  sort: Sort;
  onSort: (sort: Sort) => void;
  onEdit: (mac: string) => void;
}): ReactElement {
  const edit = (d: Device): ReactElement => (
    <RowButton
      label={`Edit ${d.name ?? d.mac}`}
      icon={SquarePenIcon}
      disabled={busy}
      onClick={() => {
        onEdit(d.mac);
      }}
    />
  );
  const open = (d: Device): ((e: MouseEvent<HTMLElement>) => void) =>
    rowClick(() => {
      window.location.hash = href('clients', d.mac);
    });
  return (
    <Card className="gap-0 overflow-hidden py-0">
      {/* wide screens: a table */}
      <div className="hidden lg:block">
        <table className="w-full border-collapse text-sm">
          <thead className="border-b">
            <SortRow sort={sort} onSort={onSort} />
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr
                key={d.mac}
                onClick={open(d)}
                className="cursor-pointer border-b transition-colors duration-fast last:border-b-0 hover:bg-muted/60"
              >
                <td className="w-2/5 max-w-0 py-2.5 pr-3 pl-5">
                  <span className="flex min-w-0 items-center gap-3">
                    <KindIcon d={d} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <Name d={d} />
                      <Address d={d} />
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <Connection d={d} vlanLabels={vlanLabels} />
                </td>
                <td className="px-3 py-2.5">
                  {d.wifi === undefined ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <SignalReading dbm={d.wifi.signal} snr={d.wifi.snr} />
                  )}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Speed d={d} />
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap text-muted-foreground tabular">
                  {d.wifi?.connected === undefined ? '—' : formatDuration(d.wifi.connected)}
                </td>
                <td className="py-1.5 pr-4 pl-2 text-right">{edit(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* phones and narrow windows: a card per device */}
      <ul className="divide-y lg:hidden">
        {devices.map((d) => (
          <li key={d.mac} className="flex flex-col gap-2 px-4 py-3">
            <span className="flex items-start justify-between gap-3">
              <span className="flex min-w-0 items-start gap-2.5 pt-1">
                <KindIcon d={d} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <Name d={d} />
                  <Address d={d} />
                </span>
              </span>
              <span className="-mr-1 shrink-0">{edit(d)}</span>
            </span>
            <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pl-6.5 text-sm">
              <Connection d={d} vlanLabels={vlanLabels} />
              {d.wifi !== undefined && <SignalReading dbm={d.wifi.signal} snr={d.wifi.snr} />}
            </span>
            {(d.down !== undefined ||
              d.up !== undefined ||
              (d.wifi?.rate ?? d.wired?.rate) !== undefined ||
              d.wifi?.connected !== undefined) && (
              <span className="flex flex-wrap gap-x-4 pl-6.5 text-xs text-muted-foreground tabular">
                <Speed d={d} />
                {d.wifi?.connected !== undefined && <span>Connected {formatDuration(d.wifi.connected)}</span>}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
