import { tr } from '@/lib/i18n';
// The Nearby networks page's opening answer: for each of this router's bands,
// how crowded its channel is and where it's quietest, by the last scan; then
// the scan itself (every band, or one) and what it costs.
import { ChevronRightIcon, ClockIcon, InfoIcon, LoaderCircleIcon, RadarIcon } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { CardHeading } from '@/components/card-heading';
import { Note } from '@/components/note';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { RegRule } from '@/lib/api/wireless';
import { href } from '@/lib/router';
import type { ScannedNetwork } from './api';
import { type BandAnswer, bandAnswer, type BandState, type Block, blockLabel, howLong, type Radio } from './model';
import { bandLabel } from './spectrum';

const stateBadge: Record<BandState, ReactElement> = {
  off: <Badge variant="outline">{tr('Off')}</Badge>,
  unscanned: <Badge variant="secondary">{tr('Not scanned')}</Badge>,
  clear: <Badge variant="success">{tr('Clear')}</Badge>,
  shared: <Badge variant="info">{tr('Shared')}</Badge>,
  quieter: <Badge variant="warning">{tr('Quieter elsewhere')}</Badge>,
};

const RADAR_NOTE = ' (radar channels: it listens for radar for a minute before it starts)';

function blocksText(blocks: readonly Block[]): string {
  return blocks.map((b) => `${blockLabel(b.channels)}${b.dfs ? RADAR_NOTE : ''}`).join(' or ');
}

function Link({ children }: { children: ReactNode }): ReactElement {
  return (
    <a href={href('wifi')} className="inline-flex items-center gap-0.5 font-medium link underline-offset-4">
      {children}
      <ChevronRightIcon className="size-4" aria-hidden />
    </a>
  );
}

/** What the neighbours of a place add up to. */
const together = (dbm: number | undefined): string => (dbm === undefined ? '(nobody)' : `(${String(Math.round(dbm))} dBm)`);

/** What the scan says about the band, in sentences. */
function BandText({ radio, a }: { radio: Radio; a: BandAnswer }): ReactElement {
  const band = bandLabel(radio.band);
  const yours = radio.width > 20 ? 'your channels' : 'your channel';
  if (a.state === 'off')
    return (
      <p className="text-sm text-muted-foreground">
        {radio.staOnly === true
          ? tr('This radio only joins other networks (client mode), so it can’t scan. ')
          : tr('Not on air now, so it has no channel to share. ')}
        <Link>{tr('Networks & Radios')}</Link>
      </p>
    );
  if (a.state === 'unscanned') return <p className="text-sm text-muted-foreground">Scan it to see who shares {yours}.</p>;
  const loudest =
    a.loudest === undefined
      ? ''
      : `, the loudest ${a.loudest.ssid ?? 'a hidden one'}${a.loudest.signal === null ? '' : ` at ${String(a.loudest.signal)} dBm`}`;
  const moveLabel = a.move === undefined ? '' : a.move.channels.length > 1 ? 'channels' : 'channel';
  return (
    <>
      <p className="text-sm">
        {a.sharing === 0
          ? tr('No other network overlaps {0}.', yours)
          : tr(
              a.sharing === 1 ? '{0} other network overlaps {1}{2}.' : '{0} other networks overlap {1}{2}.',
              String(a.sharing),
              yours,
              loudest,
            )}{' '}
        {a.sameName > 0 &&
          tr(
            '{0} your Wi-Fi name. ',
            a.sameName === a.sharing
              ? a.sharing === 1
                ? tr('It has')
                : tr('They have')
              : tr('{0} of them {1}', String(a.sameName), a.sameName === 1 ? tr('has') : tr('have')),
          )}
        <span className="text-muted-foreground">
          {a.heard === 0 ? tr('Nothing else heard on {0}.', band) : tr('{0} heard on {1} in all.', String(a.heard), band)}
        </span>
      </p>
      {a.move !== undefined ? (
        <p className="text-sm">
          {tr('Quieter at')} {radio.width} MHz: {moveLabel} {blockLabel(a.move.channels)}
          {a.move.dfs ? RADAR_NOTE : ''}. <Link>{tr('Change it')}</Link>
          {a.move.dfs && radio.acsExcludeDfs === true && (
            <span className="block text-xs text-muted-foreground">
              {tr(
                'Auto leaves out radar channels now (acs_exclude_dfs=1). Pick this block yourself, or allow radar channels on Networks & Radios.',
              )}
            </span>
          )}
        </p>
      ) : (
        a.heard > 0 &&
        a.best !== undefined && (
          <p className="text-sm text-muted-foreground">
            As quiet as anywhere on {band} {tr('at')} {radio.width} MHz.
          </p>
        )
      )}
      {a.sharing > 0 && a.ranking.length > 1 && (
        <p className="text-sm text-muted-foreground">
          {tr('The neighbors together, quietest first:')}{' '}
          {a.ranking.map((r) => `${blockLabel(r.channels)} ${together(r.dbm)}`).join(' · ')}
          {tr('. Yours')} {together(a.nowDbm)}.
        </p>
      )}
      {a.heard > 0 && a.best === undefined && (
        <p className="text-sm text-muted-foreground">
          No channel block at {radio.width} {tr('MHz is allowed in this country.')}
        </p>
      )}
      {a.free !== undefined && (
        <Note tone="info" icon={<InfoIcon />} className="text-muted-foreground">
          No other network at all on channel {blocksText(a.free.blocks)}
          {tr(': room for')} {a.free.width === 80 ? 'an' : 'a'} {a.free.width} MHz network there. Yours is {radio.width}{' '}
          {tr('MHz, which no empty stretch here fits.')}
        </Note>
      )}
    </>
  );
}

function BandRow({
  radio,
  a,
  listening,
  scanOne,
}: {
  radio: Radio;
  a: BandAnswer;
  /** This band is being scanned now. */
  listening: boolean;
  /** The button that scans this band alone, where there's a choice. */
  scanOne: ReactNode;
}): ReactElement {
  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{bandLabel(radio.band)}</h3>
            {listening ? (
              <Badge variant="info">
                <LoaderCircleIcon className="motion-safe:animate-spin" aria-hidden />
                {tr('Listening')}
              </Badge>
            ) : (
              stateBadge[a.state]
            )}
          </div>
          {a.where !== undefined && (
            <p className="text-xs text-muted-foreground tabular">
              {tr('Yours:')} {a.where} · {radio.width} MHz{radio.auto ? tr(' · picked by Auto') : ''}
            </p>
          )}
        </div>
        {scanOne}
      </div>
      <BandText radio={radio} a={a} />
    </li>
  );
}

export function ScanAnswer({
  radios,
  networks,
  rules,
  scanned,
  listening,
  scanning,
  scannable,
  status,
  stale,
  onScan,
}: {
  /** Undefined while they load. */
  radios: readonly Radio[] | undefined;
  networks: readonly ScannedNetwork[];
  rules: readonly RegRule[] | undefined;
  /** The bands the last scan listened on. */
  scanned: ReadonlySet<string>;
  /** The AP ifnames (or legacy phys) being scanned now. */
  listening: ReadonlySet<string>;
  scanning: boolean;
  /** The radios that can scan: on air. */
  scannable: readonly Radio[];
  /** The last scan, in a line. */
  status: string;
  /** Seconds since the last scan, when it's old enough to say so. */
  stale: number | undefined;
  onScan: (radios: readonly Radio[]) => void;
}): ReactElement {
  const all =
    scannable.length === 2
      ? 'Scan both bands'
      : scannable.length > 2
        ? 'Scan every band'
        : scannable[0] === undefined
          ? 'Scan'
          : `Scan ${bandLabel(scannable[0].band)}`;
  return (
    <Card className="gap-0 pb-0">
      <CardHeading title={tr('Your channels')} description={tr('How busy the air is where this router is, by the last scan.')} />
      {radios === undefined ? (
        <div className="flex flex-col gap-3 px-5 py-4">
          <Skeleton className="h-20 rounded-lg" />
          <Skeleton className="h-20 rounded-lg" />
        </div>
      ) : (
        <ul className="mt-2 divide-y border-t">
          {radios.map((r) => {
            const canScan = scannable.includes(r);
            return (
              <BandRow
                key={r.radio}
                radio={r}
                a={bandAnswer(r, networks, rules, scanned.has(r.band), radios)}
                listening={
                  scanning &&
                  ((r.ifname !== undefined && listening.has(r.ifname)) || (r.phy !== undefined && listening.has(r.phy)))
                }
                scanOne={
                  scannable.length > 1 &&
                  canScan && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={scanning}
                      aria-label={tr('Scan {0} only', bandLabel(r.band))}
                      onClick={() => {
                        onScan([r]);
                      }}
                    >
                      {tr('Scan this band')}
                    </Button>
                  )
                }
              />
            );
          })}
        </ul>
      )}
      <div className="flex flex-col gap-3 border-t px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <p className="text-sm font-medium tabular">{status}</p>
          {scannable.length > 0 && (
            <Button
              disabled={scanning}
              onClick={() => {
                onScan(scannable);
              }}
            >
              {scanning ? <LoaderCircleIcon className="motion-safe:animate-spin" /> : <RadarIcon />}
              {scanning ? tr('Scanning…') : all}
            </Button>
          )}
        </div>
        {stale !== undefined && (
          <Note tone="warning" icon={<ClockIcon />}>
            {tr('It’s been')} {howLong(stale)} {tr('since that scan. Networks come and go, so scan again for what’s there now.')}
          </Note>
        )}
        <p className="text-xs text-muted-foreground">
          {tr('Bands scan one after another. While a band scans, its devices can’t send or receive for up to a few seconds.')}
        </p>
      </div>
    </Card>
  );
}
