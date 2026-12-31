// Internet over Wi-Fi, on the Internet page and on Multi-WAN: join another
// Wi-Fi network (a phone, a hotel, the neighbour) and use it as a line that
// takes over when the main one is gone.
import { InfoIcon, LoaderCircleIcon, LockIcon, SearchIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactElement, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ApplyStatus } from '@/components/apply-status';
import { CardHeading } from '@/components/card-heading';
import { FindPlace } from '@/components/charts/find-place';
import { SignalBars } from '@/components/charts/signal-bars';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { Note } from '@/components/note';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useApply } from '@/hooks/use-apply';
import { usePoll } from '@/hooks/use-poll';
import { inAnySubnet, internetLine, ipv4, localIpv4Subnets } from '@/lib/api/network';
import type { Change } from '@/lib/api/uci';
import { getStations } from '@/lib/api/wireless';
import { LOCALE } from '@/lib/locale';
import { href } from '@/lib/router';
import { UnreachableError } from '@/lib/ubus';
import { errorMessage } from '@/lib/utils';
import { ensureMwan3Running } from '../modem/api';
import { lineInUse } from '../modem/model';
import { getScan, type ScannedRadio, scanTargets, startScan } from '../wifi-scan/api';
import { BandFilter } from '../wifi-scan/band-filter';
import { scanProblem } from '../wifi-scan/model';
import { bandLabel, type BandId, bandOrder, signalWord } from '../wifi-scan/spectrum';
import { loadUplink, loadUplinkConfigs, type UplinkData, type UplinkRadio } from './api';
import { WifiLogin } from './login';
import {
  bestBand,
  type Joinable,
  joinable,
  joinKey,
  joinRows,
  needsKey,
  removeUplinkChanges,
  SECURITY,
  stationSignal,
  type Security,
  type UplinkConfigs,
  type UplinkDraft,
  uplinkChanges,
  validateUplink,
} from './model';

const SCAN_LIMIT_MS = 100_000;

const pause = (ms: number): Promise<void> =>
  new Promise((done) => {
    window.setTimeout(done, ms);
  });

/** What these radios hear, and which of them could not listen. */
async function listen(radios: readonly string[], signal: AbortSignal): Promise<{ heard: Joinable[]; deaf: ScannedRadio[] }> {
  const end = Date.now() + SCAN_LIMIT_MS;
  // the last search that is not ours: one from before, or one that did not listen on all of these radios
  let old: number | undefined;
  let begun = false;
  while (Date.now() < end) {
    // the phone or PC that shows this page can lose the Wi-Fi for a moment while the router listens
    const s = await getScan().catch(() => undefined);
    signal.throwIfAborted();
    if (s === undefined ? !begun : s.state !== 'running') {
      if (begun && s !== undefined && s.seq !== old && radios.every((r) => scanTargets(s).includes(r))) {
        if (s.state === 'failed') throw new Error('The router could not listen. Try again in a moment.');
        return { heard: joinable(s.networks ?? []), deaf: (s.radios ?? []).filter((r) => r.error !== null) };
      }
      old = s?.seq;
      begun = await startScan(radios).then(
        () => true,
        (err: unknown) => {
          if (err instanceof UnreachableError) return false;
          if (err instanceof Error && err.cause === 'busy') return true;
          throw err;
        },
      );
    }
    begun ||= s !== undefined;
    await pause(1500);
  }
  throw new Error('The router took too long to listen. Try again in a moment.');
}

/** Why a radio could not listen. Nearby Networks asks only access points that are on the air, so it needs no words for these. */
function deafness(radio: ScannedRadio): string {
  if (radio.error === 'no access point running') return 'your own Wi-Fi is still starting. Try again in a minute.';
  if (radio.error === 'no answer in time') return 'not every network was heard. Look again.';
  return scanProblem(radio);
}

/** "2.4 and 5 GHz" */
function bandNames(row: readonly Joinable[]): string {
  const names = bandOrder.filter((b) => row.some((n) => n.band === b)).map((b) => bandLabel(b).replace(' GHz', ''));
  return `${new Intl.ListFormat(LOCALE).format(names)} GHz`;
}

function stateOf(data: UplinkData): { badge: ReactElement; detail: string; clash: string | undefined } | undefined {
  const { saved } = data;
  if (saved === undefined) return undefined;
  const iface = data.interfaces.find((i) => i.interface === saved.network);
  const radio = data.radios.find((r) => r.name === saved.radio);
  const address = iface?.['ipv4-address']?.[0];
  const clash =
    address === undefined
      ? undefined
      : localIpv4Subnets(data.interfaces).find(
          (s) => inAnySubnet(address.address, [s]) || inAnySubnet(s.address, [{ name: saved.network, ...address }]),
        )?.name;
  const role = !saved.failover
    ? 'It takes over when the main connection loses its link or address.'
    : data.service.running
      ? 'It takes over when the main connection stops answering.'
      : 'Multi-WAN is off, so it takes over only when the main connection loses its link or address.';
  if (!saved.enabled) return { badge: <Badge variant="outline">Off</Badge>, detail: role, clash };
  if (radio?.enabled === false) {
    return {
      badge: <Badge variant="warning">Wi-Fi is off</Badge>,
      detail: `Turn on the ${bandLabel(radio.band)} radio first.`,
      clash,
    };
  }
  if (iface?.up === true) {
    const main = internetLine(data.interfaces)?.interface === saved.network;
    if (lineInUse(data.configs.mwan3, data.policies?.policies.ipv4, main, (name) => name === saved.network))
      return {
        badge: <Badge variant="info">In use</Badge>,
        detail: `Address ${ipv4(iface) ?? '—'}. This is the main connection now.`,
        clash,
      };
    return { badge: <Badge variant="success">Ready</Badge>, detail: `Address ${ipv4(iface) ?? '—'}. ${role}`, clash };
  }
  // not the BSSID: while it is not joined, that is the radio's own address
  return data.link?.signal === undefined
    ? {
        badge: <Badge variant="warning">Not joined</Badge>,
        detail:
          'It is not in reach, or the password is wrong. The router tries again every few minutes, and your own Wi-Fi goes on.',
        clash,
      }
    : {
        badge: <Badge variant="warning">Waiting for an address</Badge>,
        detail: 'Joined. The network has not given an address yet.',
        clash,
      };
}

export function WifiUplinkCard({ busy = false, onChanged }: { busy?: boolean; onChanged?: () => void }): ReactElement | null {
  const { data, refresh } = usePoll(loadUplink, 10_000);
  const [draft, setDraft] = useState<UplinkDraft>();
  const [removing, setRemoving] = useState(false);
  const [search, setSearch] = useState<string>();
  const [refused, setRefused] = useState<string>();
  const close = useCallback(() => {
    setDraft(undefined);
    setRemoving(false);
    setRefused(undefined);
  }, []);
  const onApplied = useCallback(() => {
    close();
    refresh();
    onChanged?.();
  }, [close, refresh, onChanged]);
  const { state, apply, reset } = useApply(onApplied);
  const applying = state.phase === 'applying';
  const failed = refused ?? (state.phase === 'failed' ? state.message : undefined);

  // read again first: the config can have changed since the last poll
  const save = async (make: (c: UplinkConfigs) => Change[], failover: boolean): Promise<void> => {
    setRefused(undefined);
    try {
      await apply(make(await loadUplinkConfigs()), failover ? { after: ensureMwan3Running } : undefined);
    } catch (err) {
      setRefused(errorMessage(err));
    }
  };

  // a router without Wi-Fi has nothing to join with
  if (data === undefined || data.radios.length === 0) return null;
  const { saved } = data;
  const live = stateOf(data);
  const { ifname } = data;
  const joined = saved?.enabled === true && ifname !== undefined && (data.link?.signal ?? 0) < 0;
  const key = JSON.stringify([saved?.section, saved?.ssid, ifname]);

  const open = (): void => {
    reset();
    setRefused(undefined);
    setDraft(saved ?? { radio: '', ssid: '', security: 'psk2', key: '', failover: data.service.installed });
  };

  return (
    <>
      {draft === undefined && !removing && <ApplyStatus state={state} />}
      <Card>
        <CardHeading
          title="Internet over Wi-Fi"
          description="Join another Wi-Fi network, such as your phone’s hotspot, as a backup for the main connection."
        />
        <CardContent className="flex flex-col gap-4">
          {saved !== undefined && live !== undefined && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3">
              <div className="min-w-0 flex-1 basis-60">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  <span className="min-w-0 break-words">{saved.ssid}</span>
                  <span className="text-sm text-muted-foreground">
                    {bandLabel(data.radios.find((r) => r.name === saved.radio)?.band ?? '')}
                  </span>
                  {data.link?.signal !== undefined && <SignalBars dbm={data.link.signal} />}
                  {live.badge}
                </span>
                <span className="block text-sm text-muted-foreground">{live.detail}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {joined && search !== key && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearch(key);
                    }}
                  >
                    Find a better place
                  </Button>
                )}
                <Button type="button" size="sm" variant="outline" disabled={busy || applying} onClick={open}>
                  Change…
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || applying}
                  onClick={() => {
                    reset();
                    setRefused(undefined);
                    setRemoving(true);
                  }}
                >
                  Remove…
                </Button>
              </div>
            </div>
          )}
          {saved?.enabled === true && ifname !== undefined && search === key && (
            <FindPlace
              read={async () => stationSignal(await getStations(ifname, AbortSignal.timeout(3000)))}
              floor={-90}
              describe={(dbm) => ({ word: signalWord(dbm), bars: <SignalBars dbm={dbm} /> })}
              lost="Lost Wi-Fi. Move back toward the last spot."
              onStop={() => {
                setSearch(undefined);
              }}
            />
          )}
          {saved?.enabled === true && <WifiLogin />}
          {live?.clash !== undefined && (
            <Note tone="warning" icon={<TriangleAlertIcon />} title="Both networks use the same addresses">
              {saved?.ssid} and your own network ({live.clash}) have the same range. Give your own network another address on{' '}
              <a href={href('lan')} className="font-medium link">
                LAN
              </a>
              .
            </Note>
          )}
          {saved === undefined && (
            <div>
              <Button type="button" size="sm" disabled={busy || applying} onClick={open}>
                Join a network…
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={draft !== undefined}
        onOpenChange={(next) => {
          if (!next && !applying) close();
        }}
      >
        {draft !== undefined && (
          <JoinDialog
            draft={draft}
            radios={data.radios}
            canFailover={data.service.installed}
            isNew={saved === undefined}
            busy={applying}
            failed={failed}
            onChange={setDraft}
            onClose={close}
            onSave={() => {
              void save((c) => {
                const result = uplinkChanges(c, draft);
                if (!result.ok) throw new Error(result.error);
                return result.changes;
              }, draft.failover);
            }}
          />
        )}
      </Dialog>

      <Dialog
        open={removing}
        onOpenChange={(next) => {
          if (!next && !applying) close();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave {saved?.ssid}?</DialogTitle>
            <DialogDescription>
              The router forgets this network and its password. Your own Wi-Fi stays as it is.
            </DialogDescription>
          </DialogHeader>
          {failed !== undefined && <p className="text-sm text-destructive">{failed}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={applying} onClick={close}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={applying} onClick={() => void save(removeUplinkChanges, false)}>
              {applying && <LoaderCircleIcon className="animate-spin" />}
              {applying ? 'Leaving…' : 'Leave'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function JoinDialog({
  draft: d,
  radios,
  canFailover,
  isNew,
  busy,
  failed,
  onChange,
  onClose,
  onSave,
}: {
  draft: UplinkDraft;
  radios: readonly UplinkRadio[];
  canFailover: boolean;
  isNew: boolean;
  busy: boolean;
  failed: string | undefined;
  onChange: (next: UplinkDraft) => void;
  onClose: () => void;
  onSave: () => void;
}): ReactElement {
  const [heard, setHeard] = useState<Joinable[]>();
  const [deaf, setDeaf] = useState<ScannedRadio[]>([]);
  const [listening, setListening] = useState(isNew);
  const [error, setError] = useState<string>();
  const [byHand, setByHand] = useState(!isNew);
  const [wanted, setBand] = useState<BandId | 'all'>('all');
  const set = <K extends keyof UplinkDraft>(key: K, value: UplinkDraft[K]): void => {
    onChange({ ...d, [key]: value });
  };
  const errors = validateUplink(d);
  const bands = bandOrder.filter((b) => heard?.some((n) => n.band === b) === true);
  // a band can be gone after the next search
  const band = bands.some((b) => b === wanted) ? wanted : 'all';
  const rows = joinRows(heard ?? [], band);
  const radio = radios.find((r) => r.name === d.radio);
  const isPicked = (n: Joinable): boolean => n.band === radio?.band && n.ssid === d.ssid && n.security === d.security;
  const picked = rows.find((row) => row.some(isPicked));
  const chosen = byHand || picked !== undefined;
  const choice = byHand ? radios : radios.filter((r) => picked?.some((n) => n.band === r.band) === true);

  const waiting = useRef<AbortController>(undefined);
  const scan = async (): Promise<void> => {
    const { signal } = (waiting.current = new AbortController());
    const names = radios.map((r) => r.name);
    try {
      // a scan can miss a network that is there: listen twice before it says that nothing is
      let now = await listen(names, signal);
      if (now.heard.length === 0 && now.deaf.length < names.length) now = await listen(names, signal);
      const { heard: found } = now;
      setHeard((before) => [...found, ...(before ?? []).filter((n) => !found.some((x) => joinKey(x) === joinKey(n)))]);
      setDeaf(now.deaf);
    } catch (err) {
      if (!signal.aborted) setError(errorMessage(err));
    } finally {
      if (!signal.aborted) setListening(false);
    }
  };
  const start = useEffectEvent(() => {
    if (isNew) void scan();
  });
  useEffect(() => {
    start();
    return () => {
      waiting.current?.abort();
    };
  }, []);

  return (
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{isNew ? 'Join a Wi-Fi network' : 'Internet over Wi-Fi'}</DialogTitle>
        <DialogDescription>
          The firewall treats the other network as the internet. The main connection stays first.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={listening || busy}
          onClick={() => {
            setListening(true);
            setError(undefined);
            void scan();
          }}
        >
          {listening ? <LoaderCircleIcon className="animate-spin" /> : <SearchIcon />}
          {listening ? 'Listening…' : heard === undefined ? 'Look for networks' : 'Look again'}
        </Button>
        {!byHand && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setByHand(true);
            }}
          >
            Type its name
          </Button>
        )}
        <span className="text-xs text-muted-foreground">
          Your Wi-Fi, and the internet over Wi-Fi, can pause for a few seconds.
        </span>
      </div>
      {error !== undefined && <p className="text-sm text-destructive">{error}</p>}

      {heard?.length === 0 && deaf.length < radios.length && (
        <p className="text-sm text-muted-foreground">No other network was heard. A phone’s hotspot must be on and close by.</p>
      )}
      <BandFilter bands={bands} value={band} onChange={setBand} />
      {rows.length > 0 && (
        <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border" aria-label="Networks in reach">
          {rows.map((row) => {
            const n = row.find(isPicked) ?? bestBand(row);
            if (n === undefined) return null;
            const its = radios.find((r) => r.band === n.band);
            const { security } = n;
            return (
              <li key={joinKey(n)}>
                <button
                  type="button"
                  disabled={its === undefined || security === undefined || busy}
                  aria-pressed={isPicked(n)}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/60 disabled:opacity-60 aria-pressed:bg-primary/10"
                  onClick={() => {
                    if (its === undefined || security === undefined) return;
                    setByHand(false);
                    onChange({ ...d, radio: its.name, ssid: n.ssid, security, key: joinKey(n) === joinKey(d) ? d.key : '' });
                  }}
                >
                  <SignalBars dbm={row[0]?.signal ?? undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{n.ssid}</span>
                    <span className="block text-xs text-muted-foreground">
                      {bandNames(row)} ·{' '}
                      <span className={security === 'none' ? 'text-destructive' : undefined}>
                        {security === undefined ? 'needs a username, or is too old: can’t be joined here' : SECURITY[security]}
                      </span>
                    </span>
                  </span>
                  {security !== undefined && needsKey(security) && <LockIcon className="size-3.5 text-muted-foreground" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!listening && deaf.length > 0 && (
        <Note tone="warning" icon={<TriangleAlertIcon />}>
          {deaf.map((r) => `${bandLabel(r.band ?? r.phy)}: ${deafness(r)}`).join(' ')}
        </Note>
      )}

      {chosen && (
        <div className="divide-y">
          {byHand && (
            <Field id="uplink-ssid" label="Network name" error={d.ssid === '' ? undefined : errors.ssid}>
              <Input
                id="uplink-ssid"
                autoComplete="off"
                spellCheck={false}
                value={d.ssid}
                onChange={(e) => {
                  set('ssid', e.target.value);
                }}
              />
            </Field>
          )}
          {(byHand || choice.length > 1) && (
            <Field id="uplink-radio" label="Band">
              <Select
                value={d.radio}
                onValueChange={(v) => {
                  // a network can have another security on its other band
                  const there = byHand ? undefined : picked?.find((n) => n.band === radios.find((r) => r.name === v)?.band);
                  onChange({ ...d, radio: v, security: there?.security ?? d.security });
                }}
              >
                <SelectTrigger id="uplink-radio">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  {choice.map((r) => (
                    <SelectItem key={r.name} value={r.name}>
                      {bandLabel(r.band)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {byHand && (
            <Field id="uplink-security" label="Security">
              <Select
                value={d.security}
                onValueChange={(v) => {
                  if (v in SECURITY) set('security', v as Security);
                }}
              >
                <SelectTrigger id="uplink-security">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SECURITY) as Security[]).map((s) => (
                    <SelectItem key={s} value={s}>
                      {SECURITY[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {needsKey(d.security) && (
            <Field
              id="uplink-key"
              label={byHand ? 'Password' : `Password of ${d.ssid}`}
              error={d.key === '' ? undefined : errors.key}
            >
              <Input
                id="uplink-key"
                type="password"
                autoComplete="off"
                value={d.key}
                aria-invalid={d.key !== '' && errors.key !== undefined}
                onChange={(e) => {
                  set('key', e.target.value);
                }}
              />
            </Field>
          )}
          <Field
            id="uplink-failover"
            label="Switch over by itself"
            {...explain(
              canFailover
                ? 'Multi-WAN tests both connections, and moves traffic to the Wi-Fi network when the main one stops answering, also while its cable is in. Without this, it takes over only when the main connection loses its link or address. IPv6 is not backed up.'
                : 'This needs Multi-WAN. Install it on its page first. Without it, the Wi-Fi network takes over only when the main connection loses its link or address.',
              ['mwan3', 'network.wwan.metric'],
              canFailover ? { recommended: 'on' } : undefined,
            )}
          >
            <Switch
              id="uplink-failover"
              checked={d.failover && canFailover}
              disabled={!canFailover}
              onCheckedChange={(v) => {
                set('failover', v);
              }}
            />
          </Field>
        </div>
      )}
      {chosen &&
        (radio?.enabled === false ? (
          <Note tone="info" icon={<InfoIcon />} title={`${bandLabel(radio.band)} is off`}>
            Joining turns it on.
          </Note>
        ) : (
          <Note tone="info" icon={<InfoIcon />} title="Your own Wi-Fi on this band follows it">
            One radio has one channel, so your Wi-Fi on this band moves to the channel of the other network. The other bands stay
            as they are.
          </Note>
        ))}
      {failed !== undefined && <p className="text-sm text-destructive">{failed}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={busy || listening || !chosen || Object.keys(errors).length > 0} onClick={onSave}>
          {busy && <LoaderCircleIcon className="animate-spin" />}
          {busy ? 'Joining…' : isNew ? 'Join' : 'Save'}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
