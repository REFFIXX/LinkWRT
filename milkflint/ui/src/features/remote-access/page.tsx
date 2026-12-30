// WireGuard server (wg_in). Manage peers, export connection profiles and
// review which networks each client can reach.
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
  if (!running) return { tone: 'off', text: 'WireGuard server is off' };
  if (!peer.enabled || status === undefined) return { tone: 'paused', text: 'Paused' };
  if (status.latest_handshake === 0) return { tone: 'never', text: 'Never connected' };
  const from = status.endpoint === null ? undefined : status.endpoint.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (isConnected(status, now)) return { tone: 'connected', text: 'Connected', ...(from === undefined ? {} : { from }) };
  return { tone: 'seen', text: `Last connected ${formatDuration(now - status.latest_handshake)} ago` };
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
      Add a device
    </Button>
  );
  return (
    <Card className="pb-0">
      <CardHeading
        title="Devices"
        description={
          rows.length === 0
            ? 'Each device gets its own key pair and connection profile.'
            : 'Each device has a separate key pair. Select a device to view its QR code or download its configuration.'
        }
        action={add}
      />
      {rows.length === 0 ? (
        <CardContent className="border-t py-5">
          <p className="text-sm text-muted-foreground">Add a device and save your changes to generate its QR code.</p>
        </CardContent>
      ) : (
        <>
          <div className="hidden border-t lg:block">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-2.5 pr-3 pl-5 font-medium">
                    Device
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Address
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Data transferred
                  </th>
                  <th scope="col" className="py-2.5 pr-5 pl-3">
                    <span className="sr-only">Open</span>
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
                            from <span className="font-mono">{state.from}</span>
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
                        aria-label={`Open ${peerLabel(peer)}`}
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
          ? 'Add a tunnel in the AmneziaWG app and scan the QR code or import the file. The standard WireGuard app cannot use this profile.'
          : 'Add a tunnel in the WireGuard app and scan the QR code or import the file.'}{' '}
        Both contain the device’s private key. Keep them private and use them only on this device.
      </p>
      <Field
        id="conf-everything"
        label="Route all traffic through the VPN"
        hint={
          everything
            ? 'Use your home internet connection for all traffic from this device.'
            : 'Only traffic to your home network uses the VPN. Other traffic uses the device’s local connection.'
        }
      >
        <Switch id="conf-everything" checked={everything} onCheckedChange={setEverything} />
      </Field>
      {conf === undefined ? (
        <Note tone="warning" icon={<TriangleAlertIcon />}>
          {peer.privateKey === ''
            ? 'The router only has this device’s public key. Use the original configuration file on the device.'
            : 'The router has no WAN IPv4 address. Enter a public IP address or hostname under Server address.'}
        </Note>
      ) : (
        <>
          <div className="flex justify-center">
            <QrCode
              text={conf}
              label={`VPN configuration QR code for ${peerLabel(peer)}`}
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
        Connect this device
      </h3>
      {canShow ? (
        <DeviceConfig peer={peer} form={saved} data={data} />
      ) : (
        <Note tone="info" icon={<QrCodeIcon />}>
          {!saved.enabled && saved.peers.some((p) => p.section === peer.section)
            ? 'Enable the WireGuard server to view the QR code or download the configuration file.'
            : 'Save your changes to see the QR code and download the configuration file.'}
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
              <span className="text-xs">
                from <span className="font-mono">{state.from}</span>
              </span>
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
          Remove
        </Button>
      }
      actions={<Button onClick={onClose}>Done</Button>}
      onClose={onClose}
    >
      <div className="flex flex-col gap-6 px-6 py-4">
        {canShow && connect}
        <div className={cn('divide-y', canShow && 'border-t')}>
          <Field id={`${at}-name`} label="Name" hint="A name to identify this device." error={errors[`${at}-name`]}>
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
            label="Allow connections"
            hint="Turn this off to block this device without deleting its keys."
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
            label="Tunnel IP address"
            status={`Tunnel subnet: ${subnetOf(form.address, form.prefix)}`}
            why={
              <>
                Its <span className="font-mono">allowed_ips</span> on peer <span className="font-mono">{peer.section}</span> of{' '}
                {SERVER}
                {peer.otherIps.length > 0 ? `, with ${peer.otherIps.join(', ')} retained from the existing configuration` : ''}.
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
            label="Preshared key"
            hint="Optional. The router and the device must use the same preshared key. Clear the key on both to stop using it."
            error={errors[`${at}-psk`]}
          >
            <Input
              id={`${at}-psk`}
              value={peer.presharedKey}
              placeholder="None"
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
            label="DNS server"
            hint="Leave blank to use the DNS server under Settings."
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
      title="Add a device"
      description="Each device has its own keys. You can pause or remove it independently. Save to display its QR code."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={name.trim() === '' || busy} onClick={() => void add()}>
            {busy && <LoaderCircleIcon className="animate-spin" />}
            Add
          </Button>
        </>
      }
      onClose={onClose}
    >
      <div className="px-6 py-2">
        <Field id="new-peer-name" label="Name" hint="Use a name you’ll recognize, such as Sam’s phone." error={error}>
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
        badge: <Badge variant="success">Reachable</Badge>,
        text: (
          <>
            Devices connect to <span className="font-mono">{host === undefined ? data.wan.ipv4 : `${host}:${form.port}`}</span>,
            the router’s public endpoint
            {form.endpoint.trim() === '' ? '' : ' (custom address)'}. No upstream port forwarding is required.
          </>
        ),
      };
    case 'private':
      return {
        badge: <Badge variant="warning">Behind another router</Badge>,
        text: `On the upstream router${data.wan.gateway === undefined ? '' : ` (${data.wan.gateway})`}, forward UDP port ${form.port} to ${data.wan.ipv4 ?? 'this router'} to allow incoming VPN connections.`,
      };
    case 'shared':
      return {
        badge: <Badge variant="warning">Not reachable</Badge>,
        text: `Your internet provider uses carrier-grade NAT (CGNAT). The WAN address (${data.wan.ipv4 ?? 'a shared address'}) cannot receive incoming IPv4 connections. Ask your provider for a public IPv4 address${data.wan.ipv6 === undefined ? '' : `. For clients with IPv6, you can also use this router’s IPv6 address (${data.wan.ipv6}) as the server address`}.`,
      };
    case 'none':
      return { badge: <Badge variant="warning">No address</Badge>, text: 'The router has no WAN IPv4 address.' };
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
    saved.internet && 'internet access via VPN',
    saved.lan && 'your local network',
    saved.admin && 'router administration',
    saved.between && 'other VPN clients',
  ].filter((x) => x !== false);
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-col gap-1.5 p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              {!on
                ? data.exists
                  ? 'Server disabled'
                  : 'Not set up yet'
                : known.length === 0
                  ? 'No devices yet'
                  : connected === 0
                    ? `No connected devices (${String(known.length)} configured)`
                    : `${String(connected)} of ${String(known.length)} ${known.length === 1 ? 'device' : 'devices'} connected`}
            </h2>
            {/* the heading already says when it isn't set up */}
            {data.exists &&
              (on ? (
                running !== undefined ? (
                  <Badge variant="success">Running</Badge>
                ) : !statusLoaded ? (
                  <Badge variant="outline">Checking status…</Badge>
                ) : (
                  <Badge variant="destructive">Interface down</Badge>
                )
              ) : running !== undefined ? (
                <Badge variant="warning">Running</Badge>
              ) : (
                <Badge variant="secondary">Stopped</Badge>
              ))}
          </div>
          <Switch
            checked={form.enabled}
            onCheckedChange={(v) => {
              onToggle(v);
            }}
            aria-label="Enable WireGuard server"
          />
        </div>
        <p className="max-w-prose text-sm text-muted-foreground">
          {on
            ? `The server listens on UDP port ${saved.port}${running === undefined ? ' when the interface is up' : ''}.`
            : data.exists
              ? 'The server is off. You can turn it back on without replacing device keys.'
              : 'Enable the server, add a device and save. Then scan the QR code in the WireGuard app.'}
        </p>
      </div>
      {on && (
        <div className="grid divide-y border-t md:grid-cols-2 md:divide-x md:divide-y-0">
          <Cell title="External access" status={reach.badge}>
            <p>{reach.text}</p>
          </Cell>
          <Cell
            title="Allowed connections"
            status={
              <span className="text-sm font-medium">
                {allowed.length === 0 ? 'Only DNS on the router' : `${String(allowed.length)} of 4`}
              </span>
            }
          >
            <p>
              {allowed.length === 0
                ? 'Enable access under Settings to allow other connections.'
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
      ? 'the DNS server assigned to devices on your LAN'
      : 'the router’s DNS settings';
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
    if (ip === undefined) throw new Error('No IP addresses are available in the tunnel subnet.');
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
        return { peer: p, status: undefined, state: { tone: 'never', text: 'Not saved yet' } };
      return { peer: p, status: st, state: peerState(p, st, now, running !== undefined) };
    }) ?? [];
  const openPeer = form?.peers.find((p) => p.section === open);

  return (
    <>
      <PageHeader title="WireGuard Server" description="Connect to your home network from a phone or laptop when you’re away." />
      <div className="flex flex-col gap-4">
        <ApplyStatus state={state} />
        {keyError !== undefined && (
          <Alert variant="destructive" role="alert">
            <TriangleAlertIcon />
            <AlertTitle className="flex items-center justify-between gap-2">
              <span>Couldn’t save</span>
              <button
                type="button"
                aria-label="Dismiss"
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
                <AlertTitle>VPN settings changed elsewhere</AlertTitle>
                <AlertDescription>
                  The following settings changed outside this page (
                  {[...new Set(fix.map((c) => ('section' in c ? c.section : c.config)))].join(', ')}). Saving here will overwrite
                  those changes.
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    disabled={state.phase === 'applying'}
                    onClick={() => {
                      void apply(fix, { note: 'WireGuard server settings restored.' });
                    }}
                  >
                    <Undo2Icon />
                    Restore server settings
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
                    title="Settings"
                    description="Set the router’s public address and choose which networks remote devices can reach."
                  />
                  <CardContent className="flex flex-col">
                    <div className="divide-y border-t">
                      <Field
                        id="endpoint"
                        label="Server address"
                        {...explain(
                          `Clients use this address to reach the server. Leave blank to use the router’s WAN address${data.wan.ipv4 === undefined ? '' : ` (${data.wan.ipv4})`}. ${fixedAddress ? 'Your WAN address is configured as static.' : 'If your WAN address changes, use a Dynamic DNS hostname to avoid updating each device manually.'}`,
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
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium @min-[40rem]:pt-2">Dynamic DNS</p>
                          <p className="max-w-prose text-sm text-muted-foreground @min-[40rem]:pt-2">
                            {fixedAddress ? (
                              'Dynamic DNS is optional with a static public IP address.'
                            ) : (
                              <>
                                To keep the server reachable when your IP address changes, configure a hostname on the{' '}
                                <a href={href('dynamic-dns')} className="font-medium link underline-offset-4">
                                  Dynamic DNS page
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
                            'Internet access via VPN',
                            'Allow devices to use your home internet connection through the tunnel.',
                            `the forwarding ${SERVER}_wan`,
                          ],
                          [
                            'lan',
                            'LAN access',
                            'Allow access to devices on your LAN, including printers and file servers.',
                            `the forwarding ${SERVER}_lan`,
                          ],
                          [
                            'admin',
                            'Router administration',
                            'Allow access to the web interface and SSH. DNS stays available when this is off.',
                            `zone ${SERVER}’s input policy`,
                          ],
                          [
                            'between',
                            'Communication between clients',
                            'Allow VPN clients to communicate with one another.',
                            `zone ${SERVER}’s forward policy`,
                          ],
                        ] as const
                      ).map(([key, label, hint, option]) => (
                        <Field key={key} id={`access-${key}`} label={label} hint={hint} why={<>In the firewall: {option}.</>}>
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
                        label="DNS server"
                        {...explain(
                          `Leave blank to use ${homeDns}. Import the updated profile on each device after a change. You can override this setting for an individual client under Devices.`,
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
                              DNS interception is enabled. The router will handle DNS requests even if you specify another server.
                              To use the selected server, disable interception on the{' '}
                              <a href={href('dns')} className="font-medium link underline-offset-4">
                                DNS page
                              </a>
                              .
                            </Note>
                          )}
                        </div>
                      </Field>
                      <Field
                        id="disguise"
                        label="Obfuscation (AmneziaWG)"
                        {...explain(
                          'Use AmneziaWG if the network blocks standard WireGuard traffic. Each device needs an AmneziaWG-compatible client and an updated profile.',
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
                              This firmware supports WireGuard without AmneziaWG obfuscation.
                            </p>
                          )}
                          {disguised && (
                            <Note tone="warning" icon={<TriangleAlertIcon />}>
                              The standard WireGuard app cannot connect while obfuscation is enabled. Use the AmneziaWG app or a
                              compatible router.
                            </Note>
                          )}
                        </div>
                      </Field>
                    </div>
                    <MoreSettings
                      summary={
                        errors['port'] !== undefined || errors['address'] !== undefined || errors['disguise'] !== undefined
                          ? 'Check the highlighted fields'
                          : `UDP ${form.port}, tunnel ${subnetOf(form.address, form.prefix)}`
                      }
                    >
                      <Field
                        id="port"
                        label="Port"
                        hint="UDP port used by WireGuard clients."
                        why={
                          <>
                            After changing the port, import the updated profile on every device. OpenWrt stores the port as{' '}
                            <span className="font-mono">listen_port</span> on interface {SERVER}, and the rule{' '}
                            <span className="font-mono">{SERVER}_port</span> allows inbound traffic on this port.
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
                        label="Tunnel address"
                        hint={`The router’s IP address in the tunnel. Clients receive addresses in ${subnetOf(form.address, form.prefix) === '' ? 'the same subnet' : subnetOf(form.address, form.prefix)}.`}
                        why={
                          <>
                            Changing the subnet changes the client addresses. Import the updated profiles on all devices. OpenWrt
                            stores the addresses as <span className="font-mono">addresses</span> on interface {SERVER}.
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
                          label="AmneziaWG parameters"
                          hint="The router generated these values. Only change them to match an existing configuration."
                          why={
                            <>
                              Jc, Jmin and Jmax set the number and size of padding packets. S1 and S2 add padding to handshake
                              packets. H1 through H4 replace the WireGuard message types. The S and H values must match on both
                              ends. Import the updated profiles after a change. OpenWrt stores these parameters as{' '}
                              <span className="font-mono">awg_…</span> on interface {SERVER}.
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
                  <CardHeading title="Configuration summary" status={dirty ? 'Pending changes' : 'Saved settings'} />
                  <CardContent className="flex flex-col gap-4">
                    <ul className="flex flex-col gap-2">
                      {describe(form, data).map((l) => (
                        <CheckItem key={l.text} yes={l.ok}>
                          {l.text}
                        </CheckItem>
                      ))}
                    </ul>
                    <p className="border-t pt-3 text-xs text-muted-foreground">
                      OpenWrt creates a WireGuard interface ({SERVER}) with one peer per device. On the{' '}
                      <a href={`${href('firewall')}/zones`} className="font-medium link underline-offset-4">
                        Firewall page
                      </a>{' '}
                      look for zone {SERVER}. To review DNS settings, open the{' '}
                      <a href={href('dns')} className="font-medium link underline-offset-4">
                        DNS page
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
                    Remove WireGuard server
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
            <DialogTitle>Remove WireGuard server?</DialogTitle>
            <DialogDescription>
              This deletes the server interface, device keys, firewall zone and rules. Existing client profiles will stop working.
              To keep the profiles, disable the server instead.
              {dirty ? ' Unsaved changes will also be lost.' : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmRemove(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmRemove(false);
                if (data === undefined) return;
                removing.current = true;
                void apply(removal(data), {
                  note: `${data.form.enabled ? `Closed UDP port ${data.form.port}.` : 'The UDP port was already closed.'} Removed the WireGuard server, its devices, firewall zone and rules.`,
                }).then((ok) => {
                  if (ok && removing.current) setEdit(undefined);
                  removing.current = false;
                });
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
