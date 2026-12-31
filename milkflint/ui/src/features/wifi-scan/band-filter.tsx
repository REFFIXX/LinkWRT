import type { ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { bandLabel, type BandId } from './spectrum';

export function BandFilter({
  bands,
  value,
  onChange,
}: {
  bands: readonly BandId[];
  value: BandId | 'all';
  onChange: (band: BandId | 'all') => void;
}): ReactElement | null {
  if (bands.length < 2) return null;
  return (
    <div role="group" aria-label="Band" className="inline-flex w-fit gap-0.5 rounded-lg border p-0.5">
      {(['all', ...bands] as const).map((b) => (
        <Button
          key={b}
          type="button"
          size="sm"
          variant={value === b ? 'secondary' : 'ghost'}
          className="h-7 px-2.5"
          aria-pressed={value === b}
          onClick={() => {
            onChange(b);
          }}
        >
          {b === 'all' ? 'All bands' : bandLabel(b)}
        </Button>
      ))}
    </div>
  );
}
