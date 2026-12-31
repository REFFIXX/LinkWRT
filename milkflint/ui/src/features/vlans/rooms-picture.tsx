// Draws the networks as rooms (./rooms.ts).
import { EthernetPortIcon, GlobeIcon, type LucideIcon, NetworkIcon, SettingsIcon, WifiIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import { PictureFrame } from '@/components/live-picture/frame';
import { cn } from '@/lib/utils';
import { marked, type Room, roomsText } from './rooms';

function Door({
  icon: Icon,
  label,
  open,
  was,
}: {
  icon: LucideIcon;
  label: string;
  open: boolean;
  was: boolean | undefined;
}): ReactElement {
  const color = open ? 'var(--success)' : 'var(--destructive)';
  const isNew = was !== undefined && was !== open;
  return (
    <li className="flex items-center gap-2 text-xs">
      <svg viewBox="0 0 64 16" className="h-4 w-16 shrink-0 overflow-visible" aria-hidden="true">
        <path
          d={open ? 'M2 8H62' : 'M2 8H34'}
          stroke={color}
          strokeWidth={2}
          strokeOpacity={0.4}
          strokeLinecap="round"
          strokeDasharray={isNew ? '1 5' : undefined}
        />
        {open ? (
          <path d="M2 8H62" pathLength={100} stroke={color} strokeWidth={3.5} strokeLinecap="round" className="live-light" />
        ) : (
          <>
            <path d="M46 8H62" stroke="var(--muted-foreground)" strokeOpacity={0.3} strokeDasharray="2 5" />
            <path d="M36.5 4.5L43.5 11.5M43.5 4.5L36.5 11.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
          </>
        )}
      </svg>
      <Icon className={cn('size-4 shrink-0', open ? 'text-foreground' : 'text-muted-foreground')} aria-hidden />
      <span className={open ? 'text-foreground' : 'text-muted-foreground'}>
        {label}
        <span className="sr-only">{open ? ': open' : ': closed'}</span>
      </span>
    </li>
  );
}

function RoomView({
  room,
  before,
  preview,
  alone,
}: {
  room: Room;
  before: Room | undefined;
  preview: boolean;
  alone: boolean;
}): ReactElement {
  const things = marked(room, preview ? before : room);
  const was = preview ? before : room;
  return (
    <li
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border-2 p-3',
        was === undefined ? 'border-dashed border-info/60' : room.main ? 'border-primary/40' : 'border-border',
      )}
    >
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-sm font-semibold">{room.label}</span>
          {room.vid !== undefined && <span className="shrink-0 text-xs text-muted-foreground tabular">VLAN {room.vid}</span>}
        </div>
        <ul className="flex min-w-0 flex-wrap gap-1.5">
          {things.map((t) => {
            const Icon = t.kind === 'port' ? EthernetPortIcon : WifiIcon;
            return (
              <li
                key={t.key}
                data-change={t.change}
                className={cn(
                  'inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border px-2 text-xs',
                  t.change === 'new' && 'border-dashed border-info bg-info/10',
                  t.change === 'gone' && 'border-dashed line-through opacity-45',
                  t.change === 'same' && 'bg-muted/50',
                )}
              >
                <Icon className={cn('size-3.5 shrink-0', t.live ? 'text-success' : 'text-muted-foreground')} aria-hidden />
                <span className="truncate">{t.label}</span>
                {t.change !== 'same' && <span className="sr-only">{t.change === 'new' ? ' (comes in)' : ' (leaves)'}</span>}
              </li>
            );
          })}
          {things.length === 0 && <li className="text-xs text-muted-foreground">No port and no Wi-Fi yet</li>}
        </ul>
      </div>
      {!room.upstream && (
        <ul className="flex flex-col gap-1.5" aria-label={`What ${room.label} can reach`}>
          <Door icon={GlobeIcon} label="Internet" open={room.internet} was={was?.internet} />
          {!alone && <Door icon={NetworkIcon} label="Other networks" open={room.others} was={was?.others} />}
          <Door icon={SettingsIcon} label="Router settings" open={room.router} was={was?.router} />
        </ul>
      )}
    </li>
  );
}

export function RoomsPicture({
  now,
  next,
  only,
  bare = false,
}: {
  now: readonly Room[];
  next: readonly Room[];
  /** Only these rooms. */
  only?: ReadonlySet<string>;
  bare?: boolean;
}): ReactElement {
  const wanted = (r: Room): boolean => only === undefined || only.has(r.id);
  return (
    <PictureFrame
      title="Your networks as rooms"
      changed={JSON.stringify(now) !== JSON.stringify(next)}
      text={(view) => roomsText(now, next, view === 'after')}
      bare={bare}
    >
      {(view) => (
        <ul className={cn('grid min-w-0 gap-3', !bare && next.length > 1 && 'xl:grid-cols-2')}>
          {(view === 'after' ? next : now).filter(wanted).map((r) => (
            <RoomView
              key={r.id}
              room={r}
              before={now.find((x) => x.id === r.id)}
              preview={view === 'after'}
              alone={next.length < 2}
            />
          ))}
        </ul>
      )}
    </PictureFrame>
  );
}
