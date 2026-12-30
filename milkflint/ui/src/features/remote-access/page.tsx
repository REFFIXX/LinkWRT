import { tr, trNodes } from '@/lib/i18n';
// Remote access: a WireGuard server on the router (wg_in) that phones and
// laptops connect to from anywhere. It opens on the answer (on or off, the
// devices and when each last connected, and whether the internet can reach
// the router at all), then the devices, a side sheet each with its QR code
// and .conf file, then the settings. "What this sets up" says in words what
// a save will do; the save result says what it did.
import {
  ChevronRightIcon,
  DownloadIcon,
  LoaderCircleIcon,
  PlusIcon,
  QrCodeIcon,
  Trash2Icon,
  TriangleAlertIcon,
  Undo2Icon,
} from 'lucide-react';
import { type ReactElement, type ReactNode, useCallback, useRef, useState } from 'react';
import { ApplyStatus } from '@/components/apply-status';
import { CardHeading } from '@/components/card-heading';
import { EditorSheet } from '@/components/editor-sheet';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/layout/page-header';
import { Note } from '@/components/note';
import { FormSkeleton, LoadError } from '@/components/page-states';
import { QrCode } from '@/components/qr-code';
import { SaveBar } from '@/components/save-bar';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApply } from '@/hooks/use-apply';
import { useLoad } from '@/hooks/use-load';
import { usePoll } from '@/hooks/use-poll';
import { isDisguised } from '@/lib/api/amneziawg';
import { getWgStatus, isConnected, newKeys, renewInterface, type WgInterface, type WgPeer } from '@/lib/api/wireguard';
import { formatDuration } from '@/lib/format';
import { href } from '@/lib/router';
import { cn, errorMessage } from '@/lib/utils';
import { MoreSettings } from '@/components/more-settings';
import { loadServer } from './api';
import {
  confFileName,
  describe,
  DISGUISE_EDIT,
  dnsOf,
  drift,
  endpointHost,
  type Errors,
  moveTo,
  newDisguise,
  newPeerSection,
  nextPeerIp,
  type PeerForm,
  peerConfig,
  peerLabel,
  reachOf,
  removal,
  type ServerData,
  type ServerForm,
  subnetOf,
  summary,
  toChanges,
  usesOtherDns,
  validate,
} from './model';
import { CheckItem, Cell, NoWireGuard, Traffic } from './parts';
import { AWG_PEER_TYPE, PEER_TYPE, SERVER } from './sections';
import { explain } from '@/components/explain';

type Tone = 'connected' | 'seen' | 'never' | 'paused' | 'off';

/** A device's state from the running interface, on the router's clock. */
function peerState(
  peer: PeerForm,
  status: WgPeer | undefined,
  now: number,
  running: boolean,
): { tone: Tone; text: string; from?: string } {
  if (!running) return { tone: 'off', text: tr('WireGuard is off') };
  if (!peer.enabled || status === undefined) return { tone: 'paused', text: tr('Paused') };
  if (status.latest_handshake === 0) return { tone: 'never', text: tr('Never connected yet') };
  const from = status.endpoint === null ? undefined : status.endpoint.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (isConnected(status, now)) return { tone: 'connected', text: tr('Connected'), ...(from === undefined ? {} : { from }) };
  return { tone: 'seen', text: tr('Last connected {0} ago', formatDuration(now - status.latest_handshake)) };
}

function StateBadge({ tone, text }: { tone: Tone; text: string }): ReactElement {
  return (
    <Badge variant={tone === 'connected' ? 'success' : tone === 'seen' || tone === 'never' ? 'outline' : 'secondary'}>
      {text}
    </Badge>
  );
}

interface Row {
  peer: PeerForm;
  status: WgPeer | undefined;
  state: ReturnType<typeof peerState>;
}

/** The devices: a table on a wide screen, a list on a phone; a row opens its sheet. */
function Devices({
  rows,
  onOpen,
  onAdd,
}: {
  rows: readonly Row[];
  onOpen: (section: string) => void;
  onAdd: () => void;
}): ReactElement {
  const add = (
    <Button variant="outline" size="sm" onClick={onAdd}>
      <PlusIcon />
      {tr('Add a device')}
    </Button>
  );
  return (
    <Card className="pb-0">
      <CardHeading
        title={tr('Devices')}
        description={
          rows.length === 0
            ? tr('Each phone or laptop that connects has its own keys.')
            : tr('Each device has its own keys. Open one for its QR code and config file.')
        }
        action={add}
      />
      {rows.length === 0 ? (
        <CardContent className="border-t py-5">
          <p className="text-sm text-muted-foreground">
            {tr('No device is set up. Add one, save, then scan its QR code in the WireGuard app.')}
          </p>
        </CardContent>
      ) : (
        <>
          <div className="hidden border-t lg:block">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-2.5 pr-3 pl-5 font-medium">
                    {tr('Device')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    {tr('Address')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    {tr('Now')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    {tr('Carried')}
                  </th>
                  <th scope="col" className="py-2.5 pr-5 pl-3">
                    <span className="sr-only">{tr('Open')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ peer, status, state }) => (
                  <tr
                    key={peer.section}
                    onClick={() => {
                      onOpen(peer.section);
                    }}
                    className={cn(
                      'cursor-pointer border-b last:border-b-0 hover:bg-muted/60',
                      !peer.enabled && 'text-muted-foreground',
                    )}
                  >
                    <td className="max-w-64 py-2.5 pr-3 pl-5 font-medium">
                      <span className="block truncate">{peerLabel(peer)}</span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs">{peer.ip}</td>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <StateBadge tone={state.tone} text={state.text} />
                        {state.from !== undefined && (
                          <span className="text-xs text-muted-foreground">
                            {trNodes('from {0}', <span className="font-mono">{state.from}</span>)}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      {status === undefined || status.latest_handshake === 0 ? (
                        '–'
                      ) : (
                        <Traffic down={status.tx_bytes} up={status.rx_bytes} />
                      )}
                    </td>
                    <td className="py-1.5 pr-5 pl-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={tr('Open {0}', peerLabel(peer))}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(peer.section);
                        }}
                      >
                        <QrCodeIcon />
                        <ChevronRightIcon />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y border-t lg:hidden">
            {rows.map(({ peer, status, state }) => (
              <li key={peer.section}>
                <button
                  type="button"
                  onClick={() => {
                    onOpen(peer.section);
                  }}
                  className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left hover:bg-muted/60"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="truncate text-sm font-medium">{peerLabel(peer)}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">{peer.ip}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <StateBadge tone={state.tone} text={state.text} />
                      {status !== undefined && status.latest_handshake > 0 && (
                        <Traffic down={status.tx_bytes} up={status.rx_bytes} />
                      )}
                    </span>
                  </span>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

/** A device's config for its WireGuard app: QR code, the text, a download. */
function DeviceConfig({ peer, form, data }: { peer: PeerForm; form: ServerForm; data: ServerData }): ReactElement {
  const [everything, setEverything] = useState(true);
  const conf = peerConfig(peer, form, data, everything);
  const download = (): void => {
    if (conf === undefined) return;
    const url = URL.createObjectURL(new Blob([conf], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = confFileName(peer);
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {isDisguised(form.disguise)
          ? tr(
              'In the AmneziaWG app (App Store, Google Play, amnezia.org for computers), not the WireGuard app, add a tunnel, then scan this code or import the file.',
            )
          : tr(
              'In the WireGuard app (App Store, Google Play, wireguard.com for computers), add a tunnel, then scan this code or import the file.',
            )}{' '}
        {tr('It holds the device’s own key, so use it on that device only.')}
      </p>
      <Field
        id="conf-everything"
        label={tr('Send all its traffic through home')}
        hint={
          everything
            ? tr('Everything goes through your connection, so any Wi-Fi is safe.')
            : tr('Only home network traffic goes through. The rest leaves where the device is.')
        }
      >
        <Switch id="conf-everything" checked={everything} onCheckedChange={setEverything} />
      </Field>
      {conf === undefined ? (
        <Note tone="warning" icon={<TriangleAlertIcon />}>
          {peer.privateKey === ''
            ? tr(
                'It was set up elsewhere with only its public key, so this page can’t make its config. The device itself has it.',
              )
            : tr(
                'Devices have no address to connect to yet, because the internet port has none. Set one under “Address devices connect to”.',
              )}
        </Note>
      ) : (
        <>
          <div className="flex justify-center">
            <QrCode
              text={conf}
              label={tr('QR code with the WireGuard config for {0}', peerLabel(peer))}
              className="size-64 max-w-full rounded-lg border"
            />
          </div>
          <pre className="overflow-x-auto rounded-lg border bg-muted p-3 font-mono text-xs leading-relaxed select-all">
            {conf}
          </pre>
          <Button variant="outline" className="self-start" onClick={download}>
            <DownloadIcon />
            Download {confFileName(peer)}
          </Button>
        </>
      )}
    </div>
  );
}

/** A device's sheet: its name, whether it may connect, and its config once saved. Edits go into the page's form, saved with the save bar. */
function DeviceSheet({
  peer,
  row,
  form,
  saved,
  data,
  canShow,
  errors,
  onChange,
  onRemove,
  onClose,
}: {
  peer: PeerForm;
  row: Row | undefined;
  form: ServerForm;
  saved: ServerForm;
  data: ServerData;
  canShow: boolean;
  errors: Errors;
  onChange: (p: PeerForm) => void;
  onRemove: () => void;
  onClose: () => void;
}): ReactElement {
  const at = `peer-${peer.section}`;
  const state = row?.state;
  const connect = (
    <section className={cn('flex flex-col gap-3', !canShow && 'border-t pt-4')} aria-labelledby={`${at}-conf`}>
      <h3 id={`${at}-conf`} className="text-sm font-semibold">
        {tr('Connect it')}
      </h3>
      {canShow ? (
        <DeviceConfig peer={peer} form={saved} data={data} />
      ) : (
        <Note tone="info" icon={<QrCodeIcon />}>
          {!saved.enabled && saved.peers.some((p) => p.section === peer.section)
            ? tr('Its QR code and config file show here while WireGuard is on.')
            : tr('Save the settings to see its QR code and config file here.')}
        </Note>
      )}
    </section>
  );
  return (
    <EditorSheet
      title={peerLabel(peer)}
      description={
        state === undefined ? undefined : (
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            {state.text}
            {state.from !== undefined && (
              <span className="text-xs">{trNodes('from {0}', <span className="font-mono">{state.from}</span>)}</span>
            )}
            {row?.status !== undefined && row.status.latest_handshake > 0 && (
              <Traffic down={row.status.tx_bytes} up={row.status.rx_bytes} />
            )}
          </span>
        )
      }
      status={
        <Button
          variant="ghost"
          className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
          onClick={onRemove}
        >
          <Trash2Icon />
          {tr('Remove')}
        </Button>
      }
      actions={<Button onClick={onClose}>{tr('Done')}</Button>}
      onClose={onClose}
    >
      <div className="flex flex-col gap-6 px-6 py-4">
        {canShow && connect}
        <div className={cn('divide-y', canShow && 'border-t')}>
          <Field id={`${at}-name`} label="Name" hint={tr('The name on this page.')} error={errors[`${at}-name`]}>
            <Input
              id={`${at}-name`}
              value={peer.name}
              placeholder={peerLabel(peer)}
              maxLength={40}
              aria-invalid={errors[`${at}-name`] !== undefined}
              onChange={(e) => {
                onChange({ ...peer, name: e.target.value });
              }}
            />
          </Field>
          <Field
            id={`${at}-enabled`}
            label={tr('May connect')}
            hint={tr('Off pauses the device. Its key stops working until you turn it back on.')}
          >
            <Switch
              id={`${at}-enabled`}
              checked={peer.enabled}
              onCheckedChange={(v) => {
                onChange({ ...peer, enabled: v });
              }}
            />
          </Field>
          <Field
            id={`${at}-ip`}
            label={tr('Address in the tunnel')}
            status={`In ${subnetOf(form.address, form.prefix)}.`}
            why={
              <>
                {tr('Its')} <span className="font-mono">allowed_ips</span> {tr('on peer')}{' '}
                <span className="font-mono">{peer.section}</span> {tr('of')} {SERVER}
                {peer.otherIps.length > 0
                  ? tr(', with {0} retained from the existing configuration', peer.otherIps.join(', '))
                  : ''}
                .
              </>
            }
            error={errors[`${at}-ip`]}
          >
            {errors[`${at}-ip`] === undefined ? (
              <span className="py-2 font-mono text-sm">{peer.ip}</span>
            ) : (
              <Input
                id={`${at}-ip`}
                value={peer.ip}
                aria-invalid
                className="max-w-48 font-mono"
                onChange={(e) => {
                  onChange({ ...peer, ip: e.target.value.trim() });
                }}
              />
            )}
          </Field>
          <Field
            id={`${at}-psk`}
            label={tr('Pre-shared key')}
            hint={tr('Optional. Leave it empty for no pre-shared key. The QR code and config file use the key entered here.')}
            error={errors[`${at}-psk`]}
          >
            <Input
              id={`${at}-psk`}
              value={peer.presharedKey}
              placeholder={tr('None')}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={errors[`${at}-psk`] !== undefined}
              className="font-mono"
              onChange={(e) => {
                onChange({ ...peer, presharedKey: e.target.value.trim() });
              }}
            />
          </Field>
          <Field
            id={`${at}-dns`}
            label={tr('DNS server')}
            hint={tr('Only for this device. Leave it empty for the one under Settings.')}
            error={errors[`${at}-dns`]}
          >
            <Input
              id={`${at}-dns`}
              value={peer.dns}
              placeholder={dnsOf(form, data).join(', ')}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={errors[`${at}-dns`] !== undefined}
              className="font-mono"
              onChange={(e) => {
                onChange({ ...peer, dns: e.target.value });
              }}
            />
          </Field>
          {errors[`${at}-key`] !== undefined && (
            <p className="py-3 text-xs font-medium text-destructive">{errors[`${at}-key`]}</p>
          )}
        </div>
        {!canShow && connect}
      </div>
    </EditorSheet>
  );
}

function AddSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string) => Promise<void> }): ReactElement {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const add = async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await onAdd(name.trim());
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <EditorSheet
      title={tr('Add a device')}
      description={tr(
        'Each phone or laptop gets its own keys, so you can pause or remove one without touching the others. Its QR code shows after you save.',
      )}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr('Cancel')}
          </Button>
          <Button disabled={name.trim() === '' || busy} onClick={() => void add()}>
            {busy && <LoaderCircleIcon className="animate-spin" />}
            {tr('Add')}
          </Button>
        </>
      }
      onClose={onClose}
    >
      <div className="px-6 py-2">
        <Field id="new-peer-name" label="Name" hint={tr('The name on this page, e.g. Sam’s phone.')} error={error}>
          <Input
            id="new-peer-name"
            value={name}
            maxLength={40}
            onChange={(e) => {
              setName(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.trim() !== '' && !busy) void add();
            }}
          />
        </Field>
      </div>
    </EditorSheet>
  );
}

/** Whether a device outside can reach the router, and what to do when it can't. */
function reachText(form: ServerForm, data: ServerData): { badge: ReactElement; text: ReactNode } {
  const reach = reachOf(data.wan);
  const host = endpointHost(form, data);
  switch (reach) {
    case 'public':
      return {
        badge: <Badge variant="success">{tr('Reachable')}</Badge>,
        text: (
          <>
            {tr('Devices connect to')}{' '}
            <span className="font-mono">{host === undefined ? data.wan.ipv4 : `${host}:${form.port}`}</span>
            {tr(', the router’s own public address')}
            {form.endpoint.trim() === '' ? '' : tr(' (by its name)')}
            {tr('. Nothing needs forwarding anywhere else.')}
          </>
        ),
      };
    case 'private':
      return {
        badge: <Badge variant="warning">{tr('Behind another router')}</Badge>,
        text: tr(
          'On that router{0}, forward UDP port {1} to {2}, or devices can’t connect from outside.',
          data.wan.gateway === undefined ? '' : ` (${data.wan.gateway})`,
          form.port,
          data.wan.ipv4 ?? tr('this router'),
        ),
      };
    case 'shared':
      return {
        badge: <Badge variant="warning">{tr('Not reachable')}</Badge>,
        text: tr(
          'Your provider shares one public address between customers (CGNAT: the internet port has {0}), so nothing outside can connect to this router. Ask your provider for a public IPv4 address{1}.',
          data.wan.ipv4 ?? tr('a shared address'),
          data.wan.ipv6 === undefined
            ? ''
            : tr(
                '. For devices with IPv6, you can also enter this router’s IPv6 address ({0}) as the address devices connect to',
                data.wan.ipv6,
              ),
        ),
      };
    case 'none':
      return {
        badge: <Badge variant="warning">{tr('No address')}</Badge>,
        text: tr('The internet port has no IPv4 address right now.'),
      };
  }
}

/** The answer: on or off, how many devices are connected, and whether the internet can reach the router. */
function Answer({
  form,
  saved,
  data,
  rows,
  running,
  statusLoaded,
  onToggle,
}: {
  form: ServerForm;
  saved: ServerForm;
  data: ServerData;
  rows: readonly Row[];
  running: WgInterface | undefined;
  statusLoaded: boolean;
  onToggle: (v: boolean) => void;
}): ReactElement {
  // the devices as saved: one added here and not saved yet doesn't count
  const known = rows.filter((r) => saved.peers.some((p) => p.section === r.peer.section));
  const connected = known.filter((r) => r.state.tone === 'connected').length;
  const on = saved.enabled && data.exists;
  const reach = reachText(saved, data);
  const allowed = [
    saved.internet && 'the internet through home',
    saved.lan && 'your home network',
    saved.admin && 'this router’s settings',
    saved.between && 'each other',
  ].filter((x) => x !== false);
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-col gap-1.5 p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              {!on
                ? data.exists
                  ? tr('No port is open')
                  : tr('Not set up yet')
                : known.length === 0
                  ? tr('No devices yet')
                  : connected === 0
                    ? tr('No device connected now, {0} set up', String(known.length))
                    : tr(
                        known.length === 1 ? '{0} of {1} device connected' : '{0} of {1} devices connected',
                        String(connected),
                        String(known.length),
                      )}
            </h2>
            {/* the heading already says when it isn't set up */}
            {data.exists &&
              (on ? (
                running !== undefined ? (
                  <Badge variant="success">{tr('Live: up')}</Badge>
                ) : !statusLoaded ? (
                  <Badge variant="outline">{tr('Live: checking')}</Badge>
                ) : (
                  <Badge variant="destructive">{tr('Live: down')}</Badge>
                )
              ) : running !== undefined ? (
                <Badge variant="warning">{tr('Live: up')}</Badge>
              ) : (
                <Badge variant="secondary">{tr('Live: off')}</Badge>
              ))}
          </div>
          <Switch
            checked={form.enabled}
            onCheckedChange={(v) => {
              onToggle(v);
            }}
            aria-label={tr('WireGuard on')}
          />
        </div>
        <p className="max-w-prose text-sm text-muted-foreground">
          {on
            ? tr(
                'WireGuard answers at UDP port {0}{1}.',
                saved.port,
                running === undefined ? tr(', once its interface is up') : '',
              )
            : data.exists
              ? tr('No device can connect. Turn it on to open its port again. The devices keep their keys.')
              : tr('Turn it on, add a phone or a laptop, save, then scan its QR code in the WireGuard app.')}
        </p>
      </div>
      {on && (
        <div className="grid divide-y border-t md:grid-cols-2 md:divide-x md:divide-y-0">
          <Cell title={tr('From outside')} status={reach.badge}>
            <p>{reach.text}</p>
          </Cell>
          <Cell
            title={tr('Devices can reach')}
            status={
              <span className="text-sm font-medium">
                {allowed.length === 0 ? tr('Only DNS on the router') : tr('{0} of 4', String(allowed.length))}
              </span>
            }
          >
            <p>
              {allowed.length === 0
                ? tr('Nothing else. Each switch under Settings is off.')
                : `${allowed.join(', ').replace(/^./, (c) => c.toUpperCase())}.`}
            </p>
          </Cell>
        </div>
      )}
    </Card>
  );
}

export function RemoteAccessPage(): ReactElement {
  const { data, error, loading, reload } = useLoad(loadServer);
  // a static IP from the provider doesn't change; DHCP and PPPoE addresses can
  const fixedAddress = data?.wan.proto === 'static';
  const [edit, setEdit] = useState<ServerForm>();
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [keyError, setKeyError] = useState<string>();
  const showAfter = useRef<string | undefined>(undefined);
  const renew = useRef(false);
  const removing = useRef(false);
  const wgPoll = usePoll(getWgStatus, 5000);
  const status = wgPoll.data;
  const refreshStatus = wgPoll.refresh;
  const onApplied = useCallback(() => {
    setEdit(undefined);
    // a device added and saved: its sheet opens on its QR code
    if (showAfter.current !== undefined) setOpen(showAfter.current);
    showAfter.current = undefined;
    // devices added, changed or removed on a server that was already up
    if (renew.current)
      void renewInterface(SERVER)
        .catch(() => undefined)
        .finally(() => {
          reload();
          refreshStatus();
        });
    else {
      reload();
      refreshStatus();
    }
    renew.current = false;
  }, [reload, refreshStatus]);
  const { state, apply } = useApply(onApplied);

  const saved = data?.form;
  const form = edit ?? saved;
  const errors = form === undefined || data === undefined ? {} : validate(form, data);
  const dirty = edit !== undefined && JSON.stringify(edit) !== JSON.stringify(saved);
  const invalid = Object.keys(errors).length > 0;
  const fix = data === undefined || dirty ? [] : drift(data);
  const disguised = form !== undefined && isDisguised(form.disguise);
  const homeDns =
    form !== undefined && data !== undefined && dnsOf({ ...form, dns: '' }, data).some((s) => s !== form.address)
      ? 'the DNS server your devices use at home, from the DNS page'
      : 'this router, so the DNS page’s settings cover them';
  const running = status?.interfaces.find((i) => i.name === SERVER);
  // the router's clock, which the handshakes are on
  const now = status?.now ?? 0;

  const set = <K extends keyof ServerForm>(key: K, value: ServerForm[K]): void => {
    if (form !== undefined) setEdit({ ...form, [key]: value });
  };
  const savedPeer = (p: PeerForm): boolean => saved?.peers.some((s) => JSON.stringify(s) === JSON.stringify(p)) === true;

  const save = async (): Promise<void> => {
    if (data === undefined || form === undefined) return;
    let f = form;
    setKeyError(undefined);
    // the server's own key, made the first time there's something to save
    if (f.privateKey === '' && (f.enabled || f.peers.length > 0)) {
      try {
        f = { ...f, privateKey: (await newKeys()).privateKey };
      } catch (err) {
        setKeyError(errorMessage(err));
        return;
      }
    }
    const applied = summary(data.exists ? data.form : undefined, f);
    showAfter.current = f.enabled
      ? f.peers.find((p) => !data.form.peers.some((s) => s.section === p.section))?.section
      : undefined;
    const changes = toChanges(f, data);
    const peers = new Set([...f.peers, ...data.form.peers].map((p) => p.section));
    renew.current =
      f.enabled &&
      changes.some(
        (c) =>
          c.config === 'network' &&
          ('section' in c ? peers.has(c.section) : c.op === 'add' && (c.type === PEER_TYPE || c.type === AWG_PEER_TYPE)),
      );
    await apply(changes, { note: applied.join(' ') });
  };

  const addPeer = async (name: string): Promise<void> => {
    if (data === undefined || form === undefined) return;
    const ip = nextPeerIp(form);
    if (ip === undefined) throw new Error(tr('The tunnel’s network has no address left.'));
    const keys = await newKeys();
    const peer: PeerForm = {
      section: newPeerSection(form, data),
      name,
      ip,
      otherIps: [],
      enabled: true,
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      presharedKey: keys.presharedKey,
      dns: '',
    };
    // a first device turns it on: that's what it's for
    setEdit({ ...form, enabled: form.enabled || (!data.exists && form.peers.length === 0), peers: [...form.peers, peer] });
  };

  const rows: Row[] =
    form?.peers.map((p) => {
      const st = running?.peers.find((x) => x.public_key === p.publicKey);
      // added here and not saved yet: nothing to say about it
      if (saved?.peers.some((x) => x.section === p.section) !== true)
        return { peer: p, status: undefined, state: { tone: 'never', text: tr('Not saved yet') } };
      return { peer: p, status: st, state: peerState(p, st, now, running !== undefined) };
    }) ?? [];
  const openPeer = form?.peers.find((p) => p.section === open);

  return (
    <>
      <PageHeader
        title="WireGuard"
        description={tr('Phones and laptops connect to this router with the WireGuard app. This is not OpenVPN.')}
      />
      <div className="flex flex-col gap-4">
        <ApplyStatus state={state} />
        {keyError !== undefined && (
          <Alert variant="destructive" role="alert">
            <TriangleAlertIcon />
            <AlertTitle className="flex items-center justify-between gap-2">
              <span>{tr('Couldn’t save')}</span>
              <button
                type="button"
                aria-label={tr('Dismiss')}
                className="rounded cursor-pointer p-0.5 text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setKeyError(undefined);
                }}
              >
                ×
              </button>
            </AlertTitle>
            <AlertDescription>{keyError}</AlertDescription>
          </Alert>
        )}
        {error !== undefined && data === undefined ? (
          <LoadError error={error} retry={reload} />
        ) : loading || data === undefined || form === undefined || saved === undefined ? (
          <FormSkeleton />
        ) : !data.installed ? (
          <NoWireGuard onDone={reload} />
        ) : (
          <>
            <Answer
              form={form}
              saved={saved}
              data={data}
              rows={rows}
              running={running}
              statusLoaded={status !== undefined}
              onToggle={(v) => {
                set('enabled', v);
              }}
            />
            {fix.length > 0 && (
              <Alert variant="warning">
                <TriangleAlertIcon />
                <AlertTitle>{tr('Changed outside this page')}</AlertTitle>
                <AlertDescription>
                  {tr('Some parts were changed outside this page or on the Firewall page (')}
                  {[...new Set(fix.map((c) => ('section' in c ? c.section : c.config)))].join(', ')}
                  {tr('). Saving here restores this page’s settings.')}
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    disabled={state.phase === 'applying'}
                    onClick={() => {
                      void apply(fix, { note: tr('Restore this page’s settings.') });
                    }}
                  >
                    <Undo2Icon />
                    {tr('Put back')}
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="flex min-w-0 flex-col gap-4">
                <Devices
                  rows={rows}
                  onOpen={setOpen}
                  onAdd={() => {
                    setAdding(true);
                  }}
                />
                <Card>
                  <CardHeading
                    title={tr('Settings')}
                    description={tr('Where devices find the router, and what they may reach.')}
                  />
                  <CardContent className="flex flex-col">
                    <div className="divide-y border-t">
                      <Field
                        id="endpoint"
                        label={tr('Address devices connect to')}
                        {...explain(
                          `Each device’s config (its file or QR code) uses this address to find the router. Leave it empty for this router’s internet address${data.wan.ipv4 === undefined ? '' : ` (${data.wan.ipv4})`}. ${fixedAddress ? 'Your provider gives this router a fixed address, so devices can rely on it.' : 'Your provider can change that address, and devices then can’t connect until they get a new config. To avoid this, use a static IP from your provider, or a hostname that is kept up to date (Dynamic DNS, below).'}`,
                          ['milkflint.remote_access.endpoint'],
                        )}
                        error={errors['endpoint']}
                      >
                        <Input
                          id="endpoint"
                          value={form.endpoint}
                          placeholder={data.wan.ipv4 ?? 'home.example.com'}
                          aria-invalid={errors['endpoint'] !== undefined}
                          onChange={(e) => {
                            set('endpoint', e.target.value);
                          }}
                        />
                      </Field>
                      <div className="@container">
                        <div className="grid gap-2 py-3.5 @min-[40rem]:grid-cols-[minmax(10rem,15rem)_minmax(0,1fr)] @min-[40rem]:gap-8">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium @min-[40rem]:pt-2">
                            {tr('Dynamic DNS')}
                          </p>
                          <p className="max-w-prose text-sm text-muted-foreground @min-[40rem]:pt-2">
                            {fixedAddress ? (
                              tr('Your internet address is fixed, so you don’t need Dynamic DNS.')
                            ) : (
                              <>
                                {tr(
                                  'Keep a hostname pointing at your internet address, so devices still find home when your provider changes it. Set it up on the',
                                )}{' '}
                                <a href={href('dynamic-dns')} className="font-medium link underline-offset-4">
                                  {tr('Dynamic DNS page')}
                                </a>
                                .
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      {(
                        [
                          [
                            'internet',
                            'Internet through home',
                            'For devices whose config sends all their traffic home.',
                            `the forwarding ${SERVER}_wan`,
                          ],
                          [
                            'lan',
                            'Your home network',
                            'Devices, printers and drives at home, as if the device were there.',
                            `the forwarding ${SERVER}_lan`,
                          ],
                          [
                            'admin',
                            'This router’s settings',
                            'LinkWRT and SSH, from anywhere. When off, devices still get DNS from it.',
                            `zone ${SERVER}’s input policy`,
                          ],
                          [
                            'between',
                            'Each other',
                            'Devices connected this way can reach each other.',
                            `zone ${SERVER}’s forward policy`,
                          ],
                        ] as const
                      ).map(([key, label, hint, option]) => (
                        <Field
                          key={key}
                          id={`access-${key}`}
                          label={label}
                          hint={hint}
                          why={
                            <>
                              {tr('In the firewall:')} {option}.
                            </>
                          }
                        >
                          <Switch
                            id={`access-${key}`}
                            checked={form[key]}
                            onCheckedChange={(v) => {
                              set(key, v);
                            }}
                          />
                        </Field>
                      ))}
                      <Field
                        id="dns"
                        label={tr('DNS server')}
                        {...explain(
                          `The server devices ask for names. Empty: ${homeDns}. It goes into each device’s config (its file and QR code), so a device needs its config again after a change. One device can have its own: open it under Devices.`,
                          ['milkflint.remote_access.dns'],
                        )}
                        error={errors['dns']}
                      >
                        <div className="flex flex-col gap-2">
                          <Input
                            id="dns"
                            value={form.dns}
                            placeholder={dnsOf({ ...form, dns: '' }, data).join(', ')}
                            spellCheck={false}
                            autoComplete="off"
                            className="font-mono"
                            aria-invalid={errors['dns'] !== undefined}
                            onChange={(e) => {
                              set('dns', e.target.value);
                            }}
                          />
                          {data.dnsIntercept && usesOtherDns(form, data) && (
                            <Note tone="warning" icon={<TriangleAlertIcon />}>
                              {tr(
                                'The DNS page catches devices with their own DNS, so the router answers instead of this server. Turn that off on the',
                              )}{' '}
                              <a href={href('dns')} className="font-medium link underline-offset-4">
                                {tr('DNS page')}
                              </a>
                              .
                            </Note>
                          )}
                        </div>
                      </Field>
                      <Field
                        id="disguise"
                        label={tr('Disguise (AmneziaWG)')}
                        {...explain(
                          'Hides that this is a VPN, for networks that block WireGuard: some hotels, workplaces, and countries. Leave it off unless a network blocks you. The AmneziaWG app is free for phones and computers.',
                          [`network.${SERVER}.proto`],
                        )}
                        error={errors['disguise']}
                      >
                        <div className="flex flex-col gap-2">
                          <Switch
                            id="disguise"
                            checked={disguised}
                            disabled={!data.amneziawg && !disguised}
                            onCheckedChange={(v) => {
                              // back to the values as saved, so devices that have them keep working
                              set('disguise', v ? (isDisguised(saved.disguise) ? saved.disguise : newDisguise()) : {});
                            }}
                          />
                          {!data.amneziawg && !disguised && (
                            <p className="text-sm text-muted-foreground">
                              {tr('This router doesn’t have AmneziaWG. WireGuard works without it.')}
                            </p>
                          )}
                          {disguised && (
                            <Note tone="warning" icon={<TriangleAlertIcon />}>
                              {tr(
                                'Devices must use the AmneziaWG app, or a router that has it. The standard WireGuard app can’t connect while this is on.',
                              )}
                            </Note>
                          )}
                        </div>
                      </Field>
                    </div>
                    <MoreSettings
                      summary={
                        errors['port'] !== undefined || errors['address'] !== undefined || errors['disguise'] !== undefined
                          ? tr('Something to fix here')
                          : `UDP ${form.port}, tunnel ${subnetOf(form.address, form.prefix)}`
                      }
                    >
                      <Field
                        id="port"
                        label="Port"
                        hint={tr('The UDP port in every device’s config.')}
                        why={
                          <>
                            {tr('If you change it, each device needs its config again. It’s')}{' '}
                            <span className="font-mono">listen_port</span> {tr('on interface')} {SERVER}
                            {tr(', and the rule')} <span className="font-mono">{SERVER}_port</span> {tr('opens it.')}
                          </>
                        }
                        error={errors['port']}
                      >
                        <Input
                          id="port"
                          inputMode="numeric"
                          value={form.port}
                          className="max-w-32 tabular"
                          aria-invalid={errors['port'] !== undefined}
                          onChange={(e) => {
                            set('port', e.target.value.trim());
                          }}
                        />
                      </Field>
                      <Field
                        id="address"
                        label={tr('Tunnel address')}
                        hint={tr(
                          'The router’s address inside the tunnel. Devices get others in {0}.',
                          subnetOf(form.address, form.prefix) === '' ? tr('its network') : subnetOf(form.address, form.prefix),
                        )}
                        why={
                          <>
                            {tr('If you change it, all devices are renumbered and need their config again. It’s')}{' '}
                            <span className="font-mono">{tr('addresses')}</span> {tr('on interface')} {SERVER}.
                          </>
                        }
                        error={errors['address']}
                      >
                        <Input
                          id="address"
                          value={form.address}
                          className="max-w-48 font-mono"
                          aria-invalid={errors['address'] !== undefined}
                          onChange={(e) => {
                            setEdit(moveTo(form, e.target.value.trim()));
                          }}
                        />
                      </Field>
                      {disguised && (
                        <Field
                          id="disguise-Jc"
                          label={tr('Values of the disguise')}
                          hint={tr('Made for this router. Change them only to match a server or a device that has its own.')}
                          why={
                            <>
                              {tr(
                                'Jc, Jmin, and Jmax are the empty packets before a connection. S1 and S2 make its first packets longer. H1 to H4 replace WireGuard’s packet numbers. S and H have to be the same on both sides, so every device needs its config again after a change. They’re the options',
                              )}{' '}
                              <span className="font-mono">awg_…</span> {tr('on interface')} {SERVER}.
                            </>
                          }
                          error={errors['disguise']}
                        >
                          <div className="grid grid-cols-2 gap-3 @min-[40rem]:grid-cols-3">
                            {DISGUISE_EDIT.map((x) => (
                              <label key={x.option} className="flex flex-col gap-1 text-xs text-muted-foreground">
                                {x.name}
                                <Input
                                  id={`disguise-${x.name}`}
                                  value={form.disguise[x.option] ?? ''}
                                  spellCheck={false}
                                  autoComplete="off"
                                  className="tabular"
                                  aria-invalid={errors['disguise'] !== undefined}
                                  onChange={(e) => {
                                    set('disguise', { ...form.disguise, [x.option]: e.target.value.trim() });
                                  }}
                                />
                              </label>
                            ))}
                          </div>
                        </Field>
                      )}
                    </MoreSettings>
                  </CardContent>
                </Card>
              </div>

              <div className="flex flex-col gap-4">
                <Card>
                  <CardHeading title={tr('What this sets up')} status={dirty ? 'Once saved.' : 'As saved.'} />
                  <CardContent className="flex flex-col gap-4">
                    <ul className="flex flex-col gap-2">
                      {describe(form, data).map((l) => (
                        <CheckItem key={l.text} yes={l.ok}>
                          {l.text}
                        </CheckItem>
                      ))}
                    </ul>
                    <p className="border-t pt-3 text-xs text-muted-foreground">
                      {tr('This uses OpenWrt’s standard WireGuard interface (')}
                      {SERVER}, with a peer per device) and firewall zone. On the{' '}
                      <a href={`${href('firewall')}/zones`} className="font-medium link underline-offset-4">
                        {tr('Firewall page')}
                      </a>{' '}
                      {tr('it’s zone')} {SERVER}. DNS follows the{' '}
                      <a href={href('dns')} className="font-medium link underline-offset-4">
                        {tr('DNS page')}
                      </a>
                      .
                    </p>
                  </CardContent>
                </Card>
                {data.exists && (
                  <Button
                    variant="ghost"
                    className="self-start text-destructive hover:bg-destructive-subtle hover:text-destructive"
                    disabled={state.phase === 'applying'}
                    onClick={() => {
                      setConfirmRemove(true);
                    }}
                  >
                    <Trash2Icon />
                    {tr('Remove remote access')}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      <SaveBar
        visible={dirty}
        busy={state.phase === 'applying'}
        invalid={invalid}
        onSave={() => {
          void save();
        }}
        onRevert={() => {
          setEdit(undefined);
        }}
      />
      {data !== undefined && saved !== undefined && form !== undefined && openPeer !== undefined && (
        <DeviceSheet
          key={openPeer.section}
          peer={openPeer}
          row={rows.find((r) => r.peer.section === openPeer.section)}
          form={form}
          saved={saved}
          data={data}
          canShow={!dirty && savedPeer(openPeer) && data.form.enabled}
          errors={errors}
          onChange={(np) => {
            set(
              'peers',
              form.peers.map((x) => (x.section === openPeer.section ? np : x)),
            );
          }}
          onRemove={() => {
            set(
              'peers',
              form.peers.filter((x) => x.section !== openPeer.section),
            );
            setOpen(undefined);
          }}
          onClose={() => {
            setOpen(undefined);
          }}
        />
      )}
      {adding && (
        <AddSheet
          onClose={() => {
            setAdding(false);
          }}
          onAdd={addPeer}
        />
      )}
      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Remove remote access?')}</DialogTitle>
            <DialogDescription>
              {tr(
                'This removes the WireGuard interface, every device’s keys, its firewall zone and rules. Every device’s config stops working. To pause remote access instead, turn it off.',
              )}
              {dirty ? tr(' You also lose changes you haven’t saved.') : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmRemove(false);
              }}
            >
              {tr('Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmRemove(false);
                if (data === undefined) return;
                removing.current = true;
                void apply(removal(data), {
                  note: tr(
                    '{0} Deleted the WireGuard interface, its devices and its firewall zone and rules.',
                    data.form.enabled ? tr('Closed UDP port {0}.', data.form.port) : tr('Nothing was open.'),
                  ),
                }).then((ok) => {
                  if (ok && removing.current) setEdit(undefined);
                  removing.current = false;
                });
              }}
            >
              {tr('Remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
