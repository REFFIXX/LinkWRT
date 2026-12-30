import { tr } from '@/lib/i18n';
// LinkUI's own country list: how old it is, and whether it stays up to date by itself. The images
// bring theirs, and look after it on Firewall Log.
import { LoaderCircleIcon, RefreshCwIcon } from 'lucide-react';
import { type ReactElement, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { usePoll } from '@/hooks/use-poll';
import { formatBytes } from '@/lib/format';
import { errorMessage } from '@/lib/utils';
import { getCountryList, loadGeoStatus, saveGeoSettings } from './api';

/** DB-IP makes a new list every month. */
const OLD_DAYS = 45;

export function CountryData(): ReactElement | null {
  const [asked, setAsked] = useState(false);
  const status = usePoll(
    async () => {
      const now = await loadGeoStatus();
      return { ...now, days: now.made === 0 ? 0 : Math.floor((Date.now() / 1000 - now.made) / 86_400) };
    },
    asked ? 2000 : 30_000,
  );
  const [error, setError] = useState<string>();
  const s = status.data;
  if (s?.own !== true) return null;
  const busy = s.state === 'busy';
  const act = (what: Promise<void>): void => {
    setError(undefined);
    setAsked(true);
    what
      .catch((e: unknown) => {
        setError(errorMessage(e));
      })
      .finally(() => {
        status.refresh();
      });
  };
  const said =
    error ??
    (s.state === 'room'
      ? 'There is not enough room on the router for a new list.'
      : s.state === 'failed'
        ? 'The download did not work. The list you have still works.'
        : undefined);
  return (
    <details className="mt-1 border-t pt-2 text-xs text-muted-foreground">
      <summary className="cursor-pointer">
        {tr('Country list')}
        {s.made > 0 && tr(' of {0}', new Date(s.made * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' }))}
        {s.days > OLD_DAYS && <span className="text-warning"> {tr('· old')}</span>}
      </summary>
      <div className="mt-2 flex flex-col gap-2.5">
        <p>
          {formatBytes(s.country_bytes)} {tr('for the countries')}
          {s.network_bytes > 0 && tr(', {0} for the names of networks', formatBytes(s.network_bytes))}
          {tr('. It is from DB-IP, and all look-ups stay on the router.')}
        </p>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="geo-auto">{tr('Keep it up to date, once a month')}</label>
          <Switch
            id="geo-auto"
            checked={s.auto}
            onCheckedChange={(on) => {
              act(saveGeoSettings(on, s.networks));
            }}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="geo-networks">{tr('Also the names of networks')}</label>
          <Switch
            id="geo-networks"
            checked={s.networks}
            onCheckedChange={(on) => {
              act(saveGeoSettings(s.auto, on));
            }}
          />
        </div>
        {said !== undefined && <p className="text-destructive">{said}</p>}
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          disabled={busy}
          onClick={() => {
            act(getCountryList());
          }}
        >
          {busy ? <LoaderCircleIcon className="animate-spin" /> : <RefreshCwIcon />}{' '}
          {busy ? tr('Getting it…') : tr('Get a new one now')}
        </Button>
      </div>
    </details>
  );
}
