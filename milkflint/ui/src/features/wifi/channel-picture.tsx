// A band's air, under its Channel field: the neighbours' networks as hills (as wide as their channels, as
// high as they are loud), and this network among them, where it is and where a save would put it. From
// the last scan of Nearby Networks: this page starts none, as a scan holds up the Wi-Fi for a moment.
import { ChevronRightIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import { PictureFrame } from '@/components/live-picture/frame';
import { useLoad } from '@/hooks/use-load';
import { href } from '@/lib/router';
import { sharedCall } from '@/lib/shared-call';
import { getScan, loadRadios } from '../wifi-scan/api';
import { ago, hasOwnName } from '../wifi-scan/model';
import type { RadioForm } from './model';
import { type Air, airText, axis, chosenSpan, neighboursOf } from './channel-air';

const loadAir = sharedCall(async () => {
  const [scan, radios] = await Promise.all([getScan().catch(() => undefined), loadRadios().catch(() => [])]);
  return { scan, radios };
});

const H = 96;
const W = 400;

/** From nothing at the edges to its full height over the channels it uses. */
function hill(x0: number, x1: number, top: number): string {
  const side = Math.min(8, (x1 - x0) / 4);
  return `M${x0.toFixed(1)} ${String(H)}C${(x0 + side / 2).toFixed(1)} ${String(H)} ${(x0 + side / 2).toFixed(1)} ${top.toFixed(1)} ${(x0 + side).toFixed(1)} ${top.toFixed(1)}H${(x1 - side).toFixed(1)}C${(x1 - side / 2).toFixed(1)} ${top.toFixed(1)} ${(x1 - side / 2).toFixed(1)} ${String(H)} ${x1.toFixed(1)} ${String(H)}Z`;
}

export function ChannelPicture({ form, saved }: { form: RadioForm; saved: RadioForm }): ReactElement | null {
  const { data } = useLoad(loadAir);
  const line = axis(form.band);
  if (data === undefined || line === undefined) return null;
  const radio = data.radios.find((r) => r.radio === form.radio);
  const scanned =
    data.scan?.networks !== undefined && data.scan.radios?.some((r) => r.band === form.band && r.error === null) === true;
  const others = neighboursOf(
    form.band,
    (data.scan?.networks ?? []).filter((n) => !hasOwnName(n, data.radios)),
  );
  const now: Air = {
    // Auto: the channel it is on now
    span: radio?.band === form.band ? (radio.span ?? chosenSpan(saved)) : chosenSpan(saved),
    auto: saved.channel === 'auto',
  };
  const same = form.channel === saved.channel && form.width === saved.width && form.band === saved.band;
  const next: Air = same ? now : { span: chosenSpan(form), auto: form.channel === 'auto' };
  const x = (mhz: number): number => line.at(mhz) * W;
  return (
    <div className="py-3">
      <PictureFrame
        bare
        title="Nearby networks"
        changed={!same}
        text={(view) => airText(view === 'after' ? next : now, others, scanned)}
        action={
          <a href={href('wifi-scan')} className="inline-flex items-center gap-0.5 text-xs font-medium link underline-offset-4">
            {scanned && data.scan?.finished !== undefined
              ? `Scanned ${ago(Math.max(0, data.scan.now - data.scan.finished))}`
              : 'Scan for neighbors'}
            <ChevronRightIcon className="size-3.5" aria-hidden />
          </a>
        }
      >
        {(view) => {
          const mine = view === 'after' ? next : now;
          return (
            <div className="flex min-w-0 flex-col gap-1" aria-hidden="true">
              <svg viewBox={`0 0 ${String(W)} ${String(H)}`} preserveAspectRatio="none" className="h-24 w-full border-b">
                {others.map((n) => (
                  <path
                    key={n.id}
                    d={hill(x(n.span[0]), x(n.span[1]), H - n.level * (H - 14))}
                    fill="var(--muted-foreground)"
                    fillOpacity={0.14}
                    stroke="var(--muted-foreground)"
                    strokeOpacity={0.45}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {view === 'after' && now.span !== undefined && (
                  <path
                    d={hill(x(now.span[0]), x(now.span[1]), 6)}
                    fill="none"
                    stroke="var(--primary)"
                    strokeOpacity={0.35}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {mine.span !== undefined && (
                  <path
                    data-own=""
                    d={hill(x(mine.span[0]), x(mine.span[1]), 6)}
                    fill="var(--primary)"
                    fillOpacity={0.22}
                    stroke="var(--primary)"
                    strokeWidth={2}
                    strokeDasharray={view === 'after' ? '5 4' : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>
              <div className="relative h-4">
                {line.marks.map((m) => (
                  <span
                    key={m.channel}
                    className="absolute -translate-x-1/2 text-xs text-muted-foreground tabular"
                    style={{ left: `${String(line.at(m.mhz) * 100)}%` }}
                  >
                    {m.channel}
                  </span>
                ))}
              </div>
            </div>
          );
        }}
      </PictureFrame>
    </div>
  );
}
