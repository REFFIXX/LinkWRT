// What the picture of a band's air is made of (channel-picture.tsx).
import type { ScannedNetwork } from '../wifi-scan/api';
import { type BandId, bandRuns, blockSpan, channelMhz, overlapMhz, spanOf } from '../wifi-scan/spectrum';
import { blockOf, widthOf } from './channels';
import type { RadioForm } from './model';

export interface Air {
  /** MHz; unknown while Auto has not chosen */
  span: readonly [number, number] | undefined;
  auto: boolean;
}

export interface Neighbour {
  id: string;
  span: readonly [number, number];
  /** 0 to 1: how loud */
  level: number;
}

const isBand = (b: string): b is BandId => b === '2g' || b === '5g' || b === '6g';

/** Empty air between two parts of a band is drawn this wide (MHz). */
const GAP = 20;

export function axis(band: string): { at: (mhz: number) => number; marks: { channel: number; mhz: number }[] } | undefined {
  if (!isBand(band)) return undefined;
  const { runs, marks } = bandRuns(band);
  const total = runs.reduce((n, [a, b]) => n + b - a, 0) + GAP * (runs.length - 1);
  const at = (mhz: number): number => {
    let before = 0;
    for (const [a, b] of runs) {
      if (mhz <= b) return Math.min(1, (before + Math.max(0, mhz - a)) / total);
      before += b - a + GAP;
    }
    return 1;
  };
  return { at, marks: marks.map((channel) => ({ channel, mhz: channelMhz(band, channel) })) };
}

export function chosenSpan(f: Pick<RadioForm, 'band' | 'channel' | 'width'>): [number, number] | undefined {
  if (f.channel === 'auto' || !isBand(f.band)) return undefined;
  return blockSpan(f.band, blockOf(f.band, Number(f.channel), widthOf(f.width)));
}

export function neighboursOf(band: string, networks: readonly ScannedNetwork[]): Neighbour[] {
  return networks
    .filter((n) => n.band === band)
    .map((n) => ({ id: n.bssid, span: spanOf(n), level: Math.min(1, Math.max(0.08, ((n.signal ?? -90) + 95) / 60)) }))
    .sort((a, b) => a.level - b.level);
}

export function airText(mine: Air, others: readonly Neighbour[], scanned: boolean): string {
  if (mine.span === undefined)
    return mine.auto ? 'Auto picks the quietest channel when the radio starts.' : 'This radio is not broadcasting.';
  const { span } = mine;
  const place = mine.auto ? 'Auto put this network here.' : 'This is the part of the air that this network uses.';
  if (!scanned) return `${place} Scan once to see your neighbors here.`;
  const shared = others.filter((n) => overlapMhz(n.span, span) > 0).length;
  if (shared === 0) return `${place} No neighbor uses it.`;
  return `${place} ${shared === 1 ? 'One neighbor uses' : `${String(shared)} neighbors use`} it too.`;
}
