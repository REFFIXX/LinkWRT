// WireGuard client (wg_out). Choose the devices and networks that use the
// tunnel, configure DNS, the kill switch and rate limits, and review the
// resulting routes before saving.
import { LivePicture } from '@/components/live-picture/scene';
import { vpnScene } from './picture';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  FileUpIcon,
  InfoIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react';
import {
  type ComponentProps,
  createContext,
  Fragment,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
} from 'react';
import { ApplyStatus } from '@/components/apply-status';
import { CardHeading } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { useDismiss } from '@/components/layout/dismiss';
import { PageHeader } from '@/components/layout/page-header';
import { Note } from '@/components/note';
import { FormSkeleton, LoadError } from '@/components/page-states';
import { SaveBar } from '@/components/save-bar';
import { SearchSelect } from '@/components/search-select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, inputClass } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApply } from '@/hooks/use-apply';
import { useLoad } from '@/hooks/use-load';
import { usePoll } from '@/hooks/use-poll';
import { disguiseLines, isDisguised } from '@/lib/api/amneziawg';
import { getWgStatus, isConnected, parseConf, renewInterface, type WgInterface, type WgPeer } from '@/lib/api/wireguard';
import { str } from '@/lib/api/uci';
import { formatDuration } from '@/lib/format';
import { href } from '@/lib/router';
import { cn, errorMessage } from '@/lib/utils';
import { runAction as runBanipAction } from '../banip/api';
import { withSqmSync } from '../sqm/sync';
import { isMac } from '../firewall/model';
import { Choice } from '../firewall/parts';
import { Cell, CheckItem, NoWireGuard, Traffic } from '../remote-access/parts';
import { loadClient } from './api';
import { BYPASS_EXPLAIN } from './bypass';
import { deadTunnelCopy, isHandshakeStale } from './handshake';
import {
  activeDnsOf,
  clientPeer,
  type ClientForm,
  describe,
  type Device,
  drift,
  type Errors,
  fromConf,
  pickerLabel,
  removal,
  serverText,
  summary,
  toChanges,
  TUNNEL_SHARE,
  validate,
  type Who,
  whoSummary,
} from './model';
import {
  activateProfile,
  applyProfile,
  defaultProfileName,
  deleteProfile,
  newProfileId,
  type ProfileStore,
  profileFromForm,
  renameProfile,
  upsertProfile,
} from './profiles';
import { checkProfile, type ProfileCheck, saveAndApplyProfiles } from './profiles-api';
import { CLIENT, CLIENT_BYPASS4, CLIENT_BYPASS_DHCP, CLIENT_META, CLIENT_PEER, CLIENT_TABLE } from './sections';

function ImportDialog({
  open,
  onClose,
  onUse,
}: {
  open: boolean;
  onClose: () => void;
  onUse: (text: string) => string | undefined;
}): ReactElement {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const use = (t: string): void => {
    const err = onUse(t);
    setError(err);
    if (err === undefined) {
      setText('');
      onClose();
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import a WireGuard configuration</DialogTitle>
          <DialogDescription>
            Download a WireGuard configuration for a router or Linux from your VPN provider. Open the file or paste its contents
            here. Your keys stay on the router.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={text}
          rows={10}
          spellCheck={false}
          placeholder={'[Interface]\nPrivateKey = …\nAddress = …\nDNS = …\n\n[Peer]\nPublicKey = …\nEndpoint = …'}
          aria-label="WireGuard configuration"
          aria-invalid={error !== undefined}
          className={cn(inputClass, 'h-auto py-2 font-mono text-xs')}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        {error !== undefined && <p className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <label className="mr-auto inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium shadow-xs hover:bg-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
            <FileUpIcon className="size-4" />
            Open a .conf file
            <input
              type="file"
              accept=".conf,text/plain"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file !== undefined) void file.text().then(use);
                e.target.value = '';
              }}
            />
          </label>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={text.trim() === ''}
            onClick={() => {
              use(text);
            }}
          >
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function KeyInput({
  id,
  value,
  error,
  onChange,
}: {
  id: string;
  value: string;
  error: string | undefined;
  onChange: (v: string) => void;
}): ReactElement {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? 'text' : 'password'}
        autoComplete="off"
        value={value}
        className="pr-10 font-mono text-xs"
        aria-invalid={error !== undefined}
        onChange={(e) => {
          onChange(e.target.value.trim());
        }}
      />
      <button
        type="button"
        onClick={() => {
          setShow((v) => !v);
        }}
        className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
        aria-label={show ? 'Hide the key' : 'Show the key'}
      >
        {show ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
      </button>
    </div>
  );
}

function DevicePicker({
  macs,
  devices,
  error,
  onChange,
}: {
  macs: string[];
  devices: readonly Device[];
  error: string | undefined;
  onChange: (m: string[]) => void;
}): ReactElement {
  const [typed, setTyped] = useState('');
  const known = new Map(devices.map((d) => [d.mac, d]));
  const add = (mac: string): void => {
    const m = mac.trim().toLowerCase().replace(/-/g, ':');
    if (m !== '' && !macs.includes(m)) onChange([...macs, m]);
  };
  return (
    <div className="flex flex-col gap-2">
      {macs.length > 0 && (
        <ul className="flex flex-col divide-y border-y">
          {macs.map((m) => {
            const d = known.get(m);
            return (
              <li key={m} className="flex items-center gap-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{d?.name ?? 'Unknown device'}</div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {[m, d?.ip].filter((x) => x !== undefined).join(' · ')}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${d?.name ?? m} from the list`}
                  onClick={() => {
                    onChange(macs.filter((x) => x !== m));
                  }}
                >
                  <XIcon />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <SearchSelect
        id="vpn-device"
        options={devices
          .filter((d) => !macs.includes(d.mac))
          .map((d) => ({ value: d.mac, label: pickerLabel(d, devices), keywords: `${d.mac} ${d.ip ?? ''}` }))}
        value=""
        placeholder="Choose a known device…"
        onChange={add}
      />
      <div className="flex gap-2">
        <Input
          value={typed}
          placeholder="Enter a MAC address"
          className="font-mono placeholder:font-sans"
          aria-label="A device’s MAC address"
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
        <Button
          variant="outline"
          disabled={!isMac(typed.trim().replace(/-/g, ':'))}
          onClick={() => {
            add(typed);
            setTyped('');
          }}
        >
          <PlusIcon />
          Add
        </Button>
      </div>
      {error !== undefined && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

const whoOptions: { value: Who; label: string; hint: string }[] = [
  { value: 'all', label: 'All LAN devices', hint: 'All devices on your LAN use the VPN.' },
  { value: 'only', label: 'Selected devices only', hint: 'Only the devices listed here use the VPN.' },
  {
    value: 'except',
    label: 'All except selected devices',
    hint: 'The listed devices bypass the VPN. All other LAN devices use it.',
  },
  { value: 'none', label: 'No LAN devices', hint: 'Only the guest networks and VLANs selected below use the VPN.' },
];

interface Connection {
  tone: 'ok' | 'warn' | 'off';
  badge: string;
  headline: string;
  text: string;
  peer?: WgPeer;
}

function connectionState(
  form: ClientForm,
  running: WgInterface | undefined,
  now: number,
  profileName: string | undefined,
): Connection {
  if (!form.enabled)
    return {
      tone: 'off',
      badge: 'Off',
      headline: 'WireGuard client is off',
      text: 'Devices use your normal internet connection.',
    };
  const peer = running?.peers[0];
  if (running === undefined || peer === undefined) {
    return {
      tone: 'warn',
      badge: 'Inactive',
      headline: 'VPN tunnel unavailable',
      text: 'Check the server address and make sure the router can resolve its hostname.',
    };
  }
  const where = profileName !== undefined && profileName !== '' ? ` · ${profileName}` : '';
  if (isConnected(peer, now)) {
    return {
      tone: 'ok',
      badge: 'Connected',
      headline: `Connected to ${peer.endpoint ?? serverText(form)}${where}`,
      text: `Last handshake ${formatDuration(now - peer.latest_handshake)} ago.`,
      peer,
    };
  }
  if (peer.latest_handshake === 0) {
    return {
      tone: 'warn',
      badge: 'No response',
      headline: `Waiting for the first handshake${where}`,
      text: 'Check the keys and the server’s address and port.',
      peer,
    };
  }
  if (isHandshakeStale(peer, now)) {
    const dead = deadTunnelCopy(form.killSwitch);
    return {
      tone: 'warn',
      badge: 'Unresponsive',
      headline: `${dead.headline}${where}`,
      text: `${dead.text} Last handshake ${formatDuration(now - peer.latest_handshake)} ago.`,
      peer,
    };
  }
  return {
    tone: 'warn',
    badge: 'No response',
    headline: `No handshake for ${formatDuration(now - peer.latest_handshake)}${where}`,
    text: form.killSwitch
      ? 'The kill switch blocks internet access until the VPN reconnects.'
      : 'Selected devices are using the normal internet connection.',
    peer,
  };
}

/** A fold that opens itself while something in it needs fixing. */
function Fold({
  title,
  summary,
  mono = false,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  mono?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): ReactElement {
  const panel = useId();
  return (
    <div className="border-t">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={onToggle}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-sm py-2 text-left text-sm font-medium hover:text-primary"
      >
        <ChevronDownIcon
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-fast', open && 'rotate-180')}
          aria-hidden
        />
        {title}
        <span className={cn('min-w-0 flex-1 truncate text-right text-xs font-normal text-muted-foreground', mono && 'font-mono')}>
          {summary}
        </span>
      </button>
      <div id={panel} hidden={!open} className="divide-y border-t">
        {children}
      </div>
    </div>
  );
}

const opt = (name: string): ReactElement => <span className="font-mono">{name}</span>;

/** The provider's server and this router's keys and addresses, as their config file gives them. */
function ServerFields({
  form,
  errors,
  set,
}: {
  form: ClientForm;
  errors: Errors;
  set: <K extends keyof ClientForm>(key: K, value: ClientForm[K]) => void;
}): ReactElement {
  return (
    <>
      <Field
        id="vpn-host"
        label="Server"
        hint="Enter the VPN server’s hostname or IP address."
        why={
          <>
            The hostname or IP address in [Peer] Endpoint is stored as {opt('endpoint_host')} for peer {opt(CLIENT_PEER)}.
          </>
        }
        error={errors['host']}
      >
        <Input
          id="vpn-host"
          value={form.endpointHost}
          aria-invalid={errors['host'] !== undefined}
          onChange={(e) => {
            set('endpointHost', e.target.value.trim());
          }}
        />
      </Field>
      <Field
        id="vpn-port"
        label="Port"
        hint="UDP port from the Endpoint field."
        why={
          <>
            Stored as {opt('endpoint_port')} for peer {opt(CLIENT_PEER)}.
          </>
        }
        error={errors['port']}
      >
        <Input
          id="vpn-port"
          inputMode="numeric"
          value={form.endpointPort}
          className="max-w-32 tabular"
          aria-invalid={errors['port'] !== undefined}
          onChange={(e) => {
            set('endpointPort', e.target.value.trim());
          }}
        />
      </Field>
      <Field
        id="vpn-public"
        label="Server’s public key"
        hint="Use the PublicKey value from [Peer]."
        why={
          <>
            Stored as {opt('public_key')} for peer {opt(CLIENT_PEER)}.
          </>
        }
        error={errors['public']}
      >
        <Input
          id="vpn-public"
          value={form.publicKey}
          className="font-mono text-xs"
          aria-invalid={errors['public'] !== undefined}
          onChange={(e) => {
            set('publicKey', e.target.value.trim());
          }}
        />
      </Field>
      <Field
        id="vpn-private"
        label="This router’s private key"
        hint="Use the private key from your provider’s configuration. Keep it secret."
        why={
          <>
            The PrivateKey in [Interface] is stored as {opt('private_key')} on interface {opt(CLIENT)}.
          </>
        }
        error={errors['private']}
      >
        <KeyInput
          id="vpn-private"
          value={form.privateKey}
          error={errors['private']}
          onChange={(v) => {
            set('privateKey', v);
          }}
        />
      </Field>
      <Field
        id="vpn-psk"
        label="Preshared key"
        hint="Leave blank unless your provider supplied a preshared key."
        why={
          <>
            {opt('preshared_key')} for peer {opt(CLIENT_PEER)}.
          </>
        }
        error={errors['psk']}
      >
        <KeyInput
          id="vpn-psk"
          value={form.presharedKey}
          error={errors['psk']}
          onChange={(v) => {
            set('presharedKey', v);
          }}
        />
      </Field>
      <Field
        id="vpn-addresses"
        label="Addresses"
        hint="Enter the tunnel IP addresses assigned by your provider, separated by commas."
        why={
          <>
            The Address field in [Interface] can include IPv4 and IPv6 addresses. OpenWrt stores them as {opt('addresses')} on
            interface {opt(CLIENT)}.
          </>
        }
        error={errors['addresses']}
      >
        <Input
          id="vpn-addresses"
          value={form.addresses.join(', ')}
          className="font-mono"
          aria-invalid={errors['addresses'] !== undefined}
          onChange={(e) => {
            set('addresses', e.target.value.split(/,\s*/));
          }}
        />
      </Field>
      <Field
        id="vpn-mtu"
        label="MTU"
        hint="Leave blank to use the default MTU of 1420 bytes."
        why={
          <>
            Only lower the MTU if your provider recommends it. OpenWrt stores it as {opt('mtu')} on interface {opt(CLIENT)}.
          </>
        }
        error={errors['mtu']}
      >
        <Input
          id="vpn-mtu"
          inputMode="numeric"
          value={form.mtu}
          placeholder="1420"
          className="max-w-32 tabular"
          aria-invalid={errors['mtu'] !== undefined}
          onChange={(e) => {
            set('mtu', e.target.value.trim());
          }}
        />
      </Field>
      {isDisguised(form.disguise) && (
        <Field
          id="vpn-disguise"
          label="AmneziaWG settings"
          hint="Import these packet settings from your provider’s AmneziaWG configuration."
          why={
            <>
              The values must match the server. To change them, import a new configuration. OpenWrt stores them as {opt('awg_…')}{' '}
              options on interface {opt(CLIENT)}.
            </>
          }
          error={errors['disguise']}
        >
          <dl id="vpn-disguise" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {disguiseLines(form.disguise).map((l) => (
              <Fragment key={l.name}>
                <dt className="text-muted-foreground">{l.name}</dt>
                <dd className="font-mono text-xs leading-5 [overflow-wrap:anywhere]">{l.value}</dd>
              </Fragment>
            ))}
          </dl>
        </Field>
      )}
    </>
  );
}

const SERVER_ERRORS = ['disguise', 'host', 'port', 'public', 'private', 'psk', 'addresses', 'mtu'];

function checkBadge(answer: ProfileCheck | undefined): ReactElement {
  if (answer === undefined) return <Badge variant="secondary">Checking…</Badge>;
  if (answer.state === 'error') return <Badge variant="warning">Check failed. {answer.reason}</Badge>;
  if (answer.state === 'dns') return <Badge variant="warning">Server name not found</Badge>;
  const label = { ready: 'Ready', silent: 'No response', blocked: 'Handshake succeeded, no traffic' }[answer.state];
  return (
    <Badge variant={answer.state === 'ready' ? 'secondary' : 'warning'}>
      {label} · {answer.device}
    </Badge>
  );
}

const CloseMenu = createContext<() => void>(() => undefined);

function MenuItem({ onClick, ...props }: ComponentProps<typeof Button>): ReactElement {
  const close = useContext(CloseMenu);
  return (
    <Button
      variant="ghost"
      size="sm"
      {...props}
      onClick={(event) => {
        close();
        onClick?.(event);
      }}
    />
  );
}

function ProfileMenu({ name, children }: { name: string; children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useDismiss(open, setOpen, root);
  return (
    <div ref={root} className="relative">
      <Button
        ref={button}
        variant="ghost"
        size="sm"
        aria-label={name}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <EllipsisIcon />
      </Button>
      {open && (
        <div className="absolute top-full right-0 z-50 flex flex-col rounded-lg border bg-popover p-1 shadow-lg">
          <CloseMenu
            value={() => {
              button.current?.focus();
              setOpen(false);
            }}
          >
            {children}
          </CloseMenu>
        </div>
      )}
    </div>
  );
}

export function VpnClientPage(): ReactElement {
  const { data, error, loading, reload } = useLoad(loadClient);
  const [edit, setEdit] = useState<ClientForm>();
  const [profilesEdit, setProfilesEdit] = useState<ProfileStore>();
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<string[]>();
  const [details, setDetails] = useState(false);
  const [dropped, setDropped] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [renameId, setRenameId] = useState<string>();
  const [renameValue, setRenameValue] = useState('');
  const renew = useRef(false);
  const restartBanip = useRef(false);
  const [profileError, setProfileError] = useState<string>();
  const [checks, setChecks] = useState<Map<string, ProfileCheck | undefined>>(new Map());
  const checking = [...checks.values()].includes(undefined);
  const check = async (id: string): Promise<void> => {
    setChecks((previous) => new Map(previous).set(id, undefined));
    const result = await checkProfile(id).catch((): ProfileCheck => ({ state: 'error', reason: 'Couldn’t reach the router.' }));
    setChecks((previous) => new Map(previous).set(id, result));
  };
  const onApplied = useCallback(() => {
    setChecks(new Map());
    setEdit(undefined);
    setProfilesEdit(undefined);
    setImported(undefined);
    // a new server, keys or port on a tunnel that was already up
    const refresh = () => {
      if (renew.current)
        void renewInterface(CLIENT)
          .catch(() => undefined)
          .finally(reload);
      else reload();
      renew.current = false;
    };
    const shouldRestartBanip = restartBanip.current;
    restartBanip.current = false;
    if (shouldRestartBanip)
      void runBanipAction('restart')
        .catch(() => undefined)
        .finally(refresh);
    else refresh();
  }, [reload]);
  const { state, apply } = useApply(onApplied);
  const status = usePoll(getWgStatus, 5000).data;

  const saved = data?.form;
  const form = edit ?? saved;
  const profiles = data?.profiles === undefined ? undefined : (profilesEdit ?? data.profiles);
  const errors: Errors = form === undefined || data === undefined ? {} : validate(form, data);
  const dirty =
    (edit !== undefined && JSON.stringify(edit) !== JSON.stringify(saved)) ||
    (profilesEdit !== undefined && JSON.stringify(profilesEdit) !== JSON.stringify(data?.profiles));
  const turningOff = saved?.enabled === true && form?.enabled === false;
  const invalid = profiles === undefined ? !turningOff : Object.keys(errors).length > 0;
  const fix = data === undefined || dirty ? [] : drift(data);
  const running = status?.interfaces.find((i) => i.name === CLIENT);
  // the router's clock, which the handshakes are on
  const now = status?.now ?? 0;
  const blank = form?.privateKey === '' && form.publicKey === '';
  const serverWrong = SERVER_ERRORS.some((k) => errors[k] !== undefined);
  const activeName = profiles?.profiles.find((p) => p.id === profiles.active)?.name;

  const set = <K extends keyof ClientForm>(key: K, value: ClientForm[K]): void => {
    if (form !== undefined) setEdit({ ...form, [key]: value });
  };
  const setProfiles = (next: ProfileStore): void => {
    setProfilesEdit(next);
  };
  const useConf = (text: string): string | undefined => {
    if (form === undefined) return 'Not loaded yet.';
    const conf = parseConf(text);
    if ('error' in conf) return `Couldn’t import the WireGuard configuration. ${conf.error}`;
    if (isDisguised(conf.disguise) && data?.amneziawg !== true)
      return 'This configuration needs AmneziaWG. Use firmware with AmneziaWG support or ask your provider for a WireGuard configuration.';
    // a first config turns it on: that's what it's for
    const next = { ...fromConf(form, conf), enabled: form.enabled || blank };
    const notes: string[] = [];
    const skippedDns = conf.dns.filter((x) => !next.dns.includes(x));
    if (skippedDns.length > 0)
      notes.push(`Ignored DNS search domain${skippedDns.length === 1 ? '' : 's'} (${skippedDns.join(', ')}).`);
    if (next.dns.length === 0 && next.useVpnDns)
      notes.push(
        'This configuration has no DNS server. Enter one under “Use VPN DNS” or turn that option off to use the router’s DNS servers.',
      );
    else if (next.dns.length > 0 && !next.useVpnDns)
      notes.push(`The imported DNS server (${next.dns.join(', ')}) will be used if you enable “Use VPN DNS”.`);
    const all =
      conf.peer.allowedIps.length === 0 || (conf.peer.allowedIps.includes('0.0.0.0/0') && conf.peer.allowedIps.includes('::/0'));
    if (!all)
      notes.push(
        `The router ignores the imported AllowedIPs (${conf.peer.allowedIps.join(', ')}) and routes all traffic from selected devices through the VPN.`,
      );
    setImported(notes);
    setEdit(next);
    if (profiles !== undefined) {
      const id = newProfileId(profiles.profiles);
      const name = defaultProfileName(
        next.endpointHost,
        profiles.profiles.map((p) => p.name),
      );
      setProfiles(upsertProfile({ ...profiles, active: id }, profileFromForm(next, name, id)));
    }
    // what it read in, to check before saving
    setDetails(true);
    return undefined;
  };
  const conn = form === undefined ? undefined : connectionState(saved ?? form, running, now, activeName);
  const importButton = (
    <Button
      variant={blank ? 'default' : 'outline'}
      size="sm"
      onClick={() => {
        setImporting(true);
      }}
    >
      <FileUpIcon />
      {blank ? 'Import configuration' : 'Import another configuration'}
    </Button>
  );

  return (
    <>
      <PageHeader
        title="WireGuard Client"
        description="Connect to a WireGuard or AmneziaWG server and choose which devices use the VPN."
      />
      <div className="flex flex-col gap-4">
        <ApplyStatus
          state={
            profileError !== undefined
              ? {
                  phase: 'failed',
                  tone: 'destructive',
                  title: 'Couldn’t save profiles',
                  message: profileError,
                }
              : state
          }
        />
        {data !== undefined && data.profiles === undefined && (
          <LoadError error="Couldn’t read VPN profiles. You can still turn the VPN off." retry={reload} />
        )}
        {error !== undefined && data === undefined ? (
          <LoadError error={error} retry={reload} />
        ) : loading || data === undefined || form === undefined || saved === undefined || conn === undefined ? (
          <FormSkeleton />
        ) : !data.installed ? (
          <NoWireGuard onDone={reload} />
        ) : (
          <>
            <Card className="gap-0 py-0">
              <div className="flex flex-col gap-1.5 p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">
                      {blank ? 'No VPN profile configured' : conn.headline}
                    </h2>
                    {/* the heading already says when there's none */}
                    {!blank && (
                      <Badge variant={conn.tone === 'ok' ? 'success' : conn.tone === 'warn' ? 'warning' : 'secondary'}>
                        {conn.badge}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {blank && importButton}
                    <Switch
                      checked={form.enabled}
                      disabled={blank}
                      onCheckedChange={(v) => {
                        set('enabled', v);
                      }}
                      aria-label="Enable WireGuard client"
                    />
                  </div>
                </div>
                <p className="flex max-w-prose flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  {blank
                    ? 'Import the WireGuard configuration from your VPN provider. You can review the settings before saving.'
                    : conn.text}
                  {!blank && conn.peer !== undefined && conn.peer.latest_handshake > 0 && (
                    <Traffic down={conn.peer.rx_bytes} up={conn.peer.tx_bytes} />
                  )}
                </p>
              </div>
              {!blank && (
                <div className="grid divide-y border-t md:grid-cols-3 md:divide-x md:divide-y-0">
                  <Cell
                    title="VPN traffic"
                    status={
                      <span className="text-sm font-medium">{saved.enabled ? whoSummary(saved, data) : 'VPN disabled'}</span>
                    }
                  >
                    <p>Other devices and the router connect directly to the internet.</p>
                  </Cell>
                  <Cell
                    title="DNS"
                    status={
                      saved.useVpnDns && activeDnsOf(saved).length > 0 ? (
                        <Badge variant="success">VPN DNS</Badge>
                      ) : (
                        <Badge variant="secondary">Router DNS</Badge>
                      )
                    }
                  >
                    <p>
                      {saved.useVpnDns && activeDnsOf(saved).length > 0
                        ? `Selected devices use ${activeDnsOf(saved).join(', ')} through the VPN. Other devices use the router’s DNS servers.`
                        : 'All devices use the router’s DNS settings.'}
                    </p>
                  </Cell>
                  <Cell
                    title="Kill switch"
                    status={saved.killSwitch ? <Badge variant="success">On</Badge> : <Badge variant="secondary">Off</Badge>}
                  >
                    <p>
                      {saved.killSwitch
                        ? 'If the VPN disconnects, selected devices lose internet access.'
                        : 'If the VPN disconnects, selected devices use the normal internet connection.'}
                    </p>
                  </Cell>
                </div>
              )}
            </Card>
            {!blank && (
              <LivePicture
                title={dropped ? 'Traffic if the VPN disconnects' : 'VPN routing'}
                now={vpnScene(saved, data, dropped || (saved.enabled && conn.tone !== 'ok'))}
                next={vpnScene(form, data, dropped || (saved.enabled && conn.tone !== 'ok' && !dirty))}
                action={
                  <Button
                    variant={dropped ? 'secondary' : 'outline'}
                    size="sm"
                    aria-pressed={dropped}
                    onClick={() => {
                      setDropped(!dropped);
                    }}
                  >
                    Simulate a VPN disconnect
                  </Button>
                }
              />
            )}
            {fix.length > 0 && (
              <Alert variant="warning">
                <TriangleAlertIcon />
                <AlertTitle>VPN settings changed elsewhere</AlertTitle>
                <AlertDescription>
                  The following settings changed outside LinkUI (
                  {[...new Set(fix.map((c) => ('section' in c ? c.section : c.config)))].join(', ')}). Saving here will overwrite
                  those changes.
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    disabled={state.phase === 'applying'}
                    onClick={() => {
                      void apply(fix, withSqmSync(fix, { note: 'VPN settings restored.' }));
                    }}
                  >
                    <Undo2Icon />
                    Restore VPN settings
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            <div className={cn('grid items-start gap-4', !blank && 'xl:grid-cols-[minmax(0,1fr)_22rem]')}>
              <div className="flex min-w-0 flex-col gap-4">
                {!blank && profiles !== undefined && (
                  <Card>
                    <CardHeading
                      title="Profiles"
                      description="Save multiple server profiles and choose one to use."
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setImporting(true);
                          }}
                        >
                          <PlusIcon />
                          Add profile
                        </Button>
                      }
                    />
                    <CardContent className="flex flex-col gap-2">
                      {profiles.profiles.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          Import a WireGuard configuration to create your first profile.
                        </p>
                      ) : (
                        <ul className="divide-y border-t">
                          {profiles.profiles.map((p) => {
                            const active = p.id === profiles.active;
                            return (
                              <li key={p.id} className="flex flex-wrap items-center gap-2 py-3">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium">{p.name}</span>
                                    {active && <Badge variant="success">Active</Badge>}
                                    {!dirty && checks.has(p.id) && <span role="status">{checkBadge(checks.get(p.id))}</span>}
                                  </div>
                                  <p className="truncate font-mono text-xs text-muted-foreground">
                                    {p.endpointHost === '' ? 'No server configured' : `${p.endpointHost}:${p.endpointPort}`}
                                  </p>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {!active && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={state.phase === 'applying'}
                                      onClick={() => {
                                        setProfiles(activateProfile(profiles, p.id));
                                        setEdit(applyProfile(form, p));
                                        setDetails(true);
                                      }}
                                    >
                                      Activate
                                    </Button>
                                  )}
                                  <ProfileMenu name={p.name}>
                                    {status?.client?.can_check === true && !active && !isDisguised(p.disguise) && (
                                      <MenuItem
                                        disabled={dirty || checking}
                                        onClick={() => {
                                          void check(p.id);
                                        }}
                                      >
                                        Check
                                      </MenuItem>
                                    )}
                                    <MenuItem
                                      onClick={() => {
                                        setRenameId(p.id);
                                        setRenameValue(p.name);
                                      }}
                                    >
                                      Rename
                                    </MenuItem>
                                    <MenuItem
                                      className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                                      disabled={profiles.profiles.length <= 1 && active}
                                      onClick={() => {
                                        const next = deleteProfile(profiles, p.id);
                                        setProfiles(next);
                                        const nextActive = next.profiles.find((x) => x.id === next.active);
                                        if (nextActive !== undefined && p.id === profiles.active)
                                          setEdit(applyProfile(form, nextActive));
                                      }}
                                    >
                                      <Trash2Icon />
                                      Delete
                                    </MenuItem>
                                  </ProfileMenu>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeading
                    title="Device routing"
                    description="Other devices and the router continue to use the direct internet connection."
                  />
                  <CardContent className="flex flex-col gap-4">
                    <Choice
                      label="Devices on your LAN"
                      value={form.who}
                      options={whoOptions}
                      columns={2}
                      onChange={(v) => {
                        set('who', v);
                      }}
                    />
                    {errors['who'] !== undefined && <p className="text-xs font-medium text-destructive">{errors['who']}</p>}
                    {(form.who === 'only' || form.who === 'except') && (
                      <DevicePicker
                        macs={form.macs}
                        devices={data.devices}
                        error={errors['macs']}
                        onChange={(m) => {
                          set('macs', m);
                        }}
                      />
                    )}
                    {data.guestZones.length > 0 && (
                      <div className="divide-y border-t">
                        {data.guestZones.map((g) => (
                          <Field
                            key={g.id}
                            id={`vpn-guest-${g.id}`}
                            label={`All devices on ${g.label}`}
                            hint="Route traffic from every device on this guest network through the VPN."
                          >
                            <Switch
                              id={`vpn-guest-${g.id}`}
                              checked={form.guests.includes(g.id)}
                              onCheckedChange={(v) => {
                                set('guests', v ? [...form.guests, g.id] : form.guests.filter((x) => x !== g.id));
                              }}
                            />
                          </Field>
                        ))}
                      </div>
                    )}
                    {(data.vlanZones?.length ?? 0) > 0 && (
                      <div className="divide-y border-t">
                        {(data.vlanZones ?? []).map((vl) => {
                          const curVlans = form.vlans ?? [];
                          return (
                            <Field
                              key={vl.id}
                              id={`vpn-vlan-${vl.id}`}
                              label={`All devices on ${vl.label}`}
                              hint="Route all wired and wireless devices on this VLAN through the VPN."
                            >
                              <Switch
                                id={`vpn-vlan-${vl.id}`}
                                checked={curVlans.includes(vl.id)}
                                onCheckedChange={(v) => {
                                  set('vlans', v ? [...curVlans, vl.id] : curVlans.filter((x) => x !== vl.id));
                                }}
                              />
                            </Field>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeading title="Kill switch, DNS and speed limits" />
                  <CardContent>
                    <div className="divide-y border-t">
                      <Field
                        id="vpn-kill"
                        label="Kill switch"
                        hint="Block internet access for these devices if the VPN disconnects."
                        why={
                          <>
                            If the tunnel loses its routes, a routing rule ({opt(`${CLIENT}_kill`)}) blocks traffic from selected
                            devices. A firewall rule for each network ({opt(`${CLIENT}_leak_lan`)}
                            …) prevents traffic from leaving via the WAN.
                          </>
                        }
                      >
                        <Switch
                          id="vpn-kill"
                          checked={form.killSwitch}
                          onCheckedChange={(v) => {
                            set('killSwitch', v);
                          }}
                        />
                      </Field>
                      <Field
                        id="vpn-dns"
                        label="Use VPN DNS"
                        hint="Devices using the VPN send DNS requests through the tunnel. Other devices keep using the router’s DNS settings."
                        why={
                          <>
                            A local DNS forwarder ({opt('milkflint-vpn')}) sends requests from selected devices to the VPN
                            provider’s DNS servers through the tunnel ({opt(`milkflint.${CLIENT_META}`)}). dnsmasq still resolves
                            local hostnames. The router and other devices use the servers configured under DNS.
                          </>
                        }
                        error={errors['dns']}
                      >
                        <div className="flex flex-col gap-2">
                          <Switch
                            id="vpn-dns"
                            checked={form.useVpnDns}
                            onCheckedChange={(v) => {
                              set('useVpnDns', v);
                            }}
                          />
                          {form.useVpnDns && (
                            <Input
                              aria-label="VPN DNS servers"
                              value={form.dns.join(', ')}
                              placeholder="10.64.0.1"
                              className="font-mono"
                              aria-invalid={errors['dns'] !== undefined}
                              onChange={(e) => {
                                set('dns', e.target.value.split(/,\s*/));
                              }}
                            />
                          )}
                        </div>
                      </Field>
                      {data.sqm && (
                        <Field
                          id="vpn-shaper"
                          label="Smart Queue for VPN traffic"
                          hint="Share bandwidth between devices so a large download doesn’t slow down other connections."
                          why={
                            <>
                              The WAN queue treats the VPN as a single connection. Set the tunnel speed limits{' '}
                              {String(Math.round((1 - TUNNEL_SHARE) * 100))}% below the WAN rates
                              {data.wanRates === undefined ? '' : ` (${String(data.wanRates.down)}/${String(data.wanRates.up)})`}.
                              If latency increases during downloads, lower the limits. The tunnel uses the SQM queue{' '}
                              {opt(`sqm.${CLIENT}`)}.
                            </>
                          }
                          error={errors['shaper']}
                        >
                          <div className="flex flex-col gap-2">
                            <Switch
                              id="vpn-shaper"
                              checked={form.shaper}
                              onCheckedChange={(v) => {
                                set('shaper', v);
                              }}
                            />
                            {form.shaper && (
                              <div className="grid grid-cols-2 gap-2">
                                {(
                                  [
                                    ['downMbit', 'Download', ArrowDownIcon],
                                    ['upMbit', 'Upload', ArrowUpIcon],
                                  ] as const
                                ).map(([key, label, Icon]) => (
                                  <div key={key} className="relative">
                                    <Input
                                      aria-label={`${label}, Mbit/s`}
                                      inputMode="decimal"
                                      value={form[key]}
                                      className="pr-20"
                                      aria-invalid={errors['shaper'] !== undefined}
                                      onChange={(e) => {
                                        set(key, e.target.value.trim());
                                      }}
                                    />
                                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center gap-1 text-xs text-muted-foreground">
                                      Mbit/s
                                      <Icon className="size-3.5" aria-hidden />
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </Field>
                      )}
                      <Field
                        id="vpn-bypass"
                        label="VPN exceptions"
                        {...explain(BYPASS_EXPLAIN, [
                          `milkflint.${CLIENT_META}.bypass_domain`,
                          `dhcp.${CLIENT_BYPASS_DHCP}`,
                          `firewall.${CLIENT_BYPASS4}`,
                        ])}
                        error={errors['bypass']}
                      >
                        <Input
                          id="vpn-bypass"
                          value={form.bypassDomains.join(', ')}
                          placeholder="netflix.com, example.org"
                          aria-invalid={errors['bypass'] !== undefined}
                          onChange={(e) => {
                            set('bypassDomains', e.target.value === '' ? [] : e.target.value.split(/,\s*/));
                          }}
                        />
                      </Field>
                    </div>
                  </CardContent>
                </Card>

                {!blank && (
                  <Card>
                    <CardHeading
                      title="VPN server settings"
                      description="Use the settings from the configuration file unless your provider specifies a change."
                      action={importButton}
                    />
                    <CardContent className="flex flex-col gap-3">
                      {imported !== undefined && imported.length > 0 && (
                        <Note tone="info" icon={<InfoIcon />} title="Import notes">
                          <ul className="list-disc pl-4">
                            {imported.map((n) => (
                              <li key={n}>{n}</li>
                            ))}
                          </ul>
                        </Note>
                      )}
                      <Fold
                        title="Server, keys and addresses"
                        summary={serverWrong ? 'Check the highlighted fields' : serverText(form)}
                        mono={!serverWrong && form.endpointHost.trim() !== ''}
                        open={details || serverWrong}
                        onToggle={() => {
                          setDetails((d) => !(d || serverWrong));
                        }}
                      >
                        <ServerFields form={form} errors={errors} set={set} />
                      </Fold>
                    </CardContent>
                  </Card>
                )}
              </div>

              <div className="flex flex-col gap-4">
                {!blank && (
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
                        OpenWrt uses the WireGuard interface ({CLIENT}), routing table {CLIENT_TABLE}, policy routing rules and
                        firewall zone {CLIENT}. LinkUI manages the packet marks and kill switch rules
                        {data.sqm ? ' as well as Smart Queue' : ''}. The{' '}
                        <a href={`${href('firewall')}/rules`} className="font-medium link underline-offset-4">
                          Firewall page
                        </a>{' '}
                        shows which rules belong to the WireGuard client.
                      </p>
                    </CardContent>
                  </Card>
                )}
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
                    Remove WireGuard client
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
          if (data === undefined || form === undefined || (profiles === undefined && !turningOff)) return;
          const next = profiles === undefined ? { ...data.form, enabled: false } : form;
          const applied = summary(data.exists ? data.form : undefined, next, data);
          const changes = toChanges(next, data);
          renew.current =
            form.enabled &&
            changes.some((c) => c.config === 'network' && 'section' in c && c.section === clientPeer(form, data).name);
          void saveAndApplyProfiles(profiles, next, async (synced) => {
            setProfilesEdit(synced);
            setProfileError(undefined);
            const ok = await apply(changes, withSqmSync(changes, { note: applied.join(' ') }));
            if (ok) setProfilesEdit(undefined);
          }).catch((err: unknown) => {
            setProfileError(errorMessage(err));
          });
        }}
        onRevert={() => {
          setEdit(undefined);
          setProfilesEdit(undefined);
          setProfileError(undefined);
          setImported(undefined);
        }}
      />
      <Dialog
        open={renameId !== undefined}
        onOpenChange={(o) => {
          if (!o) setRenameId(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename profile</DialogTitle>
            <DialogDescription>Choose a profile name, such as a city or server location.</DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            maxLength={64}
            onChange={(e) => {
              setRenameValue(e.target.value);
            }}
          />
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setRenameId(undefined);
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={renameValue.trim() === '' || profiles === undefined || renameId === undefined}
              onClick={() => {
                if (profiles === undefined || renameId === undefined) return;
                setProfiles(renameProfile(profiles, renameId, renameValue));
                setRenameId(undefined);
              }}
            >
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ImportDialog
        open={importing}
        onClose={() => {
          setImporting(false);
        }}
        onUse={useConf}
      />
      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove WireGuard client?</DialogTitle>
            <DialogDescription>
              This removes the WireGuard interface, its keys, routing rules, firewall zone and kill switch
              {data?.sqm === true ? ' as well as the VPN queue' : ''}. All devices will connect directly to the internet. To keep
              these settings, disable the client instead.{dirty ? ' Unsaved changes will also be lost.' : ''}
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
                const changes = removal(data);
                const banipGlobal = data.present.banip?.find((section) => section['.name'] === 'global');
                restartBanip.current =
                  changes.some((change) => change.config === 'banip') && str(banipGlobal, 'ban_enabled') === '1';
                void apply(
                  changes,
                  withSqmSync(changes, {
                    note: 'WireGuard client removed. All devices now connect directly to the internet.',
                  }),
                ).then((ok) => {
                  if (ok) {
                    setEdit(undefined);
                    setProfilesEdit(undefined);
                    setProfileError(undefined);
                  }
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
