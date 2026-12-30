import { tr } from '@/lib/i18n';
// Send through a VPN: chosen devices' internet traffic goes through a VPN
// provider's WireGuard server (wg_out), with a kill switch. It opens on the
// answer (on or off, whether the tunnel is up and when it last heard from the
// server, who goes through it), then who uses it, protection and speed, and
// the provider's server details from their config file. "What this sets up"
// says in words what a save will do; the save result says what it did.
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
          <DialogTitle>{tr('Use a provider’s WireGuard config')}</DialogTitle>
          <DialogDescription>
            {tr(
              'Pick a server on your VPN provider’s website (Mullvad, Proton VPN, IVPN, AzireVPN and others), and download its WireGuard file for a router or Linux. Open or paste the file here. Its keys stay on this router.',
            )}
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={text}
          rows={10}
          spellCheck={false}
          placeholder={'[Interface]\nPrivateKey = …\nAddress = …\nDNS = …\n\n[Peer]\nPublicKey = …\nEndpoint = …'}
          aria-label={tr('The WireGuard config')}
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
            {tr('Open a .conf file')}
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
            {tr('Cancel')}
          </Button>
          <Button
            disabled={text.trim() === ''}
            onClick={() => {
              use(text);
            }}
          >
            {tr('Use it')}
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
        aria-label={show ? tr('Hide the key') : tr('Show the key')}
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
                  <div className="truncate text-sm">{d?.name ?? tr('Unknown device')}</div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {[m, d?.ip].filter((x) => x !== undefined).join(' · ')}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={tr('Take {0} off the list', d?.name ?? m)}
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
        placeholder={tr('Add a device the router knows…')}
        onChange={add}
      />
      <div className="flex gap-2">
        <Input
          value={typed}
          placeholder={tr('or its MAC address')}
          className="font-mono placeholder:font-sans"
          aria-label={tr('A device’s MAC address')}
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
          {tr('Add')}
        </Button>
      </div>
      {error !== undefined && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

const whoOptions: { value: Who; label: string; hint: string }[] = [
  {
    value: 'all',
    get label(): string {
      return tr('Every home device');
    },
    get hint(): string {
      return tr('Everything on your home network goes through the VPN.');
    },
  },
  {
    value: 'only',
    label: 'Only these',
    get hint(): string {
      return tr('Only the devices listed go through the VPN.');
    },
  },
  {
    value: 'except',
    label: 'All but these',
    get hint(): string {
      return tr(
        'Everything on your home network but the devices listed, such as a games console, a work laptop or a TV app that blocks VPNs.',
      );
    },
  },
  {
    value: 'none',
    label: 'No home devices',
    get hint(): string {
      return tr('Only the guest networks switched on below go through it.');
    },
  },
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
      headline: 'Every device goes out directly',
      text: tr('Nothing goes through the VPN until you turn it on.'),
    };
  const peer = running?.peers[0];
  if (running === undefined || peer === undefined) {
    return {
      tone: 'warn',
      badge: 'Not up',
      headline: 'The tunnel isn’t up',
      text: tr('Check the server’s address. The router has to find it first.'),
    };
  }
  const where = profileName !== undefined && profileName !== '' ? ` · ${profileName}` : '';
  if (isConnected(peer, now)) {
    return {
      tone: 'ok',
      badge: 'Connected',
      headline: `Connected to ${peer.endpoint ?? serverText(form)}${where}`,
      text: tr('Last handshake {0} ago.', formatDuration(now - peer.latest_handshake)),
      peer,
    };
  }
  if (peer.latest_handshake === 0) {
    return {
      tone: 'warn',
      badge: 'No answer',
      headline: `No answer from the server yet${where}`,
      text: tr('Check the keys and the server’s address and port.'),
      peer,
    };
  }
  if (isHandshakeStale(peer, now)) {
    const dead = deadTunnelCopy(form.killSwitch);
    return {
      tone: 'warn',
      badge: 'Not answering',
      headline: `${dead.headline}${where}`,
      text: tr('{0} Last handshake {1} ago.', dead.text, formatDuration(now - peer.latest_handshake)),
      peer,
    };
  }
  return {
    tone: 'warn',
    badge: 'No answer',
    headline: `No answer from the server for ${formatDuration(now - peer.latest_handshake)}${where}`,
    text: form.killSwitch
      ? tr('With the kill switch on, its devices have no internet meanwhile.')
      : tr('Its devices go out directly meanwhile.'),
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
        hint={tr('The provider’s server: a hostname or address.')}
        why={
          <>
            {tr('The config’s [Peer] Endpoint. It’s')} {opt('endpoint_host')} {tr('on peer')} {opt(CLIENT_PEER)}.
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
        hint={tr('UDP, from the same Endpoint.')}
        why={
          <>
            {tr('It’s')} {opt('endpoint_port')} {tr('on peer')} {opt(CLIENT_PEER)}.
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
        label={tr('Server’s public key')}
        hint={tr('The config’s [Peer] PublicKey.')}
        why={
          <>
            {tr('It’s')} {opt('public_key')} {tr('on peer')} {opt(CLIENT_PEER)}.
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
        label={tr('This router’s private key')}
        hint={tr('What the provider knows this router by.')}
        why={
          <>
            {tr('The config’s [Interface] PrivateKey:')} {opt('private_key')} {tr('on interface')} {opt(CLIENT)}.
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
        label={tr('Preshared key')}
        hint={tr('Only if the config has one.')}
        why={
          <>
            {opt('preshared_key')} {tr('on peer')} {opt(CLIENT_PEER)}.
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
        label={tr('Addresses')}
        hint={tr('This router’s addresses in the provider’s network, separated by commas.')}
        why={
          <>
            {tr('The config’s [Interface] Address. An IPv6 one carries IPv6 too. It’s')} {opt('addresses')} {tr('on interface')}{' '}
            {opt(CLIENT)}.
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
        hint={tr('Empty for WireGuard’s 1420.')}
        why={
          <>
            {tr('Lower it only if the provider says so. It’s')} {opt('mtu')} {tr('on interface')} {opt(CLIENT)}.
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
          label={tr('Disguise (AmneziaWG)')}
          hint={tr('Hides from the network that this is a VPN. From your provider’s config.')}
          why={
            <>
              {tr('The server expects exactly these values. Change them only with a new config. They’re the')} {opt('awg_…')}{' '}
              {tr('options on interface')} {opt(CLIENT)}.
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
  if (answer === undefined) return <Badge variant="secondary">{tr('Checking…')}</Badge>;
  if (answer.state === 'error')
    return (
      <Badge variant="warning">
        {tr('Couldn’t check.')} {answer.reason}
      </Badge>
    );
  if (answer.state === 'dns') return <Badge variant="warning">{tr('Server name not found')}</Badge>;
  const label = { ready: 'Ready', silent: 'Not answering', blocked: 'Answers, but no traffic' }[answer.state];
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
    const result = await checkProfile(id).catch((): ProfileCheck => ({
      state: 'error',
      reason: tr('Couldn’t reach the router.'),
    }));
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
    if (form === undefined) return tr('Not loaded yet.');
    const conf = parseConf(text);
    if ('error' in conf) return tr('That isn’t a WireGuard config this page can use: {0}', conf.error);
    if (isDisguised(conf.disguise) && data?.amneziawg !== true)
      return tr('That config is for AmneziaWG, which this router doesn’t have. Ask your provider for a plain WireGuard config.');
    // a first config turns it on: that's what it's for
    const next = { ...fromConf(form, conf), enabled: form.enabled || blank };
    const notes: string[] = [];
    const skippedDns = conf.dns.filter((x) => !next.dns.includes(x));
    if (skippedDns.length > 0)
      notes.push(`Its search domain${skippedDns.length === 1 ? '' : 's'} (${skippedDns.join(', ')}) aren’t used.`);
    if (next.dns.length === 0 && next.useVpnDns)
      notes.push(
        'It didn’t list a DNS server. Enter one under “Use VPN’s DNS”, or turn that switch off to keep this router’s DNS.',
      );
    else if (next.dns.length > 0 && !next.useVpnDns)
      notes.push(`Its DNS server (${next.dns.join(', ')}) was saved, ready if you turn “Use VPN’s DNS” back on.`);
    const all =
      conf.peer.allowedIps.length === 0 || (conf.peer.allowedIps.includes('0.0.0.0/0') && conf.peer.allowedIps.includes('::/0'));
    if (!all)
      notes.push(
        `Its AllowedIPs (${conf.peer.allowedIps.join(', ')}) aren’t used. This page sends all of a device’s traffic through the VPN.`,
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
      {blank ? tr('Use a config') : tr('New config')}
    </Button>
  );

  return (
    <>
      <PageHeader
        title={tr('Send Through a VPN')}
        description={tr('Send chosen devices’ internet traffic through a VPN provider’s WireGuard server, with a kill switch.')}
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
                      {blank ? tr('No VPN set up yet') : conn.headline}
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
                      aria-label={tr('VPN on')}
                    />
                  </div>
                </div>
                <p className="flex max-w-prose flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  {blank
                    ? tr(
                        'Start with your VPN provider’s WireGuard config file. “Use a config” reads it in, and you can check everything here before you save.',
                      )
                    : conn.text}
                  {!blank && conn.peer !== undefined && conn.peer.latest_handshake > 0 && (
                    <Traffic down={conn.peer.rx_bytes} up={conn.peer.tx_bytes} />
                  )}
                </p>
              </div>
              {!blank && (
                <div className="grid divide-y border-t md:grid-cols-3 md:divide-x md:divide-y-0">
                  <Cell
                    title={tr('Goes through the tunnel')}
                    status={
                      <span className="text-sm font-medium">
                        {saved.enabled ? whoSummary(saved, data) : tr('Nothing while it’s off')}
                      </span>
                    }
                  >
                    <p>{tr('Everything else goes out directly, also the router’s own traffic.')}</p>
                  </Cell>
                  <Cell
                    title="DNS"
                    status={
                      saved.useVpnDns && activeDnsOf(saved).length > 0 ? (
                        <Badge variant="success">{tr('VPN’s DNS')}</Badge>
                      ) : (
                        <Badge variant="secondary">{tr('Router’s DNS')}</Badge>
                      )
                    }
                  >
                    <p>
                      {saved.useVpnDns && activeDnsOf(saved).length > 0
                        ? tr(
                            'Its devices use {0} through the tunnel. Other devices keep this router’s DNS.',
                            activeDnsOf(saved).join(', '),
                          )
                        : tr('All devices keep this router’s DNS.')}
                    </p>
                  </Cell>
                  <Cell
                    title={tr('Kill switch')}
                    status={
                      saved.killSwitch ? (
                        <Badge variant="success">{tr('On')}</Badge>
                      ) : (
                        <Badge variant="secondary">{tr('Off')}</Badge>
                      )
                    }
                  >
                    <p>
                      {saved.killSwitch
                        ? tr('If the tunnel drops, its devices get no internet.')
                        : tr('If the tunnel drops, its devices go out directly until it’s back.')}
                    </p>
                  </Cell>
                </div>
              )}
            </Card>
            {!blank && (
              <LivePicture
                title={dropped ? 'If the VPN drops' : 'Which way your devices go'}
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
                    What if the VPN drops?
                  </Button>
                }
              />
            )}
            {fix.length > 0 && (
              <Alert variant="warning">
                <TriangleAlertIcon />
                <AlertTitle>{tr('Changed outside this page')}</AlertTitle>
                <AlertDescription>
                  {tr('Some settings of this VPN were changed elsewhere (')}
                  {[...new Set(fix.map((c) => ('section' in c ? c.section : c.config)))].join(', ')}
                  {tr('). Saving here puts them back as this page sets them.')}
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    disabled={state.phase === 'applying'}
                    onClick={() => {
                      void apply(fix, withSqmSync(fix, { note: tr('Put its parts back as this page sets them.') }));
                    }}
                  >
                    <Undo2Icon />
                    {tr('Put back')}
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            <div className={cn('grid items-start gap-4', !blank && 'xl:grid-cols-[minmax(0,1fr)_22rem]')}>
              <div className="flex min-w-0 flex-col gap-4">
                {!blank && profiles !== undefined && (
                  <Card>
                    <CardHeading
                      title={tr('Profiles')}
                      description={tr('Named servers (USA, France…). One is active. The rest stay on this router.')}
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setImporting(true);
                          }}
                        >
                          <PlusIcon />
                          {tr('Add profile')}
                        </Button>
                      }
                    />
                    <CardContent className="flex flex-col gap-2">
                      {profiles.profiles.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          {tr('No saved profiles yet. Import a config to make one.')}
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
                                    {active && <Badge variant="success">{tr('Active')}</Badge>}
                                    {!dirty && checks.has(p.id) && <span role="status">{checkBadge(checks.get(p.id))}</span>}
                                  </div>
                                  <p className="truncate font-mono text-xs text-muted-foreground">
                                    {p.endpointHost === '' ? tr('No server yet') : `${p.endpointHost}:${p.endpointPort}`}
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
                                      {tr('Activate')}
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
                                        {tr('Check')}
                                      </MenuItem>
                                    )}
                                    <MenuItem
                                      onClick={() => {
                                        setRenameId(p.id);
                                        setRenameValue(p.name);
                                      }}
                                    >
                                      {tr('Rename')}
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
                                      {tr('Delete')}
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
                    title={tr('Who uses it')}
                    description={tr('The rest, and the router itself, go out directly as before.')}
                  />
                  <CardContent className="flex flex-col gap-4">
                    <Choice
                      label={tr('Home-network devices')}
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
                            label={tr('Everything on {0}', g.label)}
                            hint={tr('Every device on this guest network goes through it.')}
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
                              label={tr('Everything on {0}', vl.label)}
                              hint={tr('Sends every wired and Wi-Fi device on this VLAN through the VPN.')}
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
                  <CardHeading title={tr('Protection and speed')} />
                  <CardContent>
                    <div className="divide-y border-t">
                      <Field
                        id="vpn-kill"
                        label={tr('Kill switch')}
                        hint={tr('If the tunnel drops, its devices get no internet instead of going out unprotected.')}
                        why={
                          <>
                            {tr('When the tunnel’s routes are gone, a routing rule (')}
                            {opt(`${CLIENT}_kill`)}
                            {tr(') blocks their traffic, and a firewall rule per network (')}
                            {opt(`${CLIENT}_leak_lan`)}
                            {tr('…) drops what would leave by the internet port.')}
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
                        label={tr('Use VPN’s DNS')}
                        hint={tr(
                          'Devices sent through the VPN use its DNS server through the tunnel. Other devices keep this router’s DNS.',
                        )}
                        why={
                          <>
                            {tr('Lookups from marked devices go to a local forwarder (')}
                            {opt('milkflint-vpn')}
                            {tr(') that asks the provider’s DNS through the tunnel (')}
                            {opt(`milkflint.${CLIENT_META}`)}
                            {tr(
                              '), while names on your network still come from dnsmasq. Other devices and the router itself keep the DNS page’s servers.',
                            )}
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
                              aria-label={tr('VPN DNS servers')}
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
                          label={tr('Smart Queue in the tunnel')}
                          hint={tr('Keeps the tunnel’s devices apart, so one download doesn’t slow the rest.')}
                          why={
                            <>
                              {tr(
                                'The internet port’s queue sees the tunnel as one connection, so it can’t keep the devices apart. Start',
                              )}{' '}
                              {String(Math.round((1 - TUNNEL_SHARE) * 100))}
                              {tr('% under the internet port’s rates')}
                              {data.wanRates === undefined ? '' : ` (${String(data.wanRates.down)}/${String(data.wanRates.up)})`}
                              {tr('. Lower them if latency still climbs while one device downloads. It’s SQM’s queue')}{' '}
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
                                      aria-label={tr('{0}, Mbit/s', label)}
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
                        label={tr('Sites that go direct')}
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
                      title={tr('The provider’s server')}
                      description={tr('From the config file. Change it here only if the provider says so.')}
                      action={importButton}
                    />
                    <CardContent className="flex flex-col gap-3">
                      {imported !== undefined && imported.length > 0 && (
                        <Note tone="info" icon={<InfoIcon />} title={tr('Read in, apart from:')}>
                          <ul className="list-disc pl-4">
                            {imported.map((n) => (
                              <li key={n}>{n}</li>
                            ))}
                          </ul>
                        </Note>
                      )}
                      <Fold
                        title={tr('Server, keys and addresses')}
                        summary={serverWrong ? tr('Something to fix here') : serverText(form)}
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
                        {CLIENT}, with the server as its peer, routes in table
                        {CLIENT_TABLE}), routing rules that send marked devices there, firewall zone {CLIENT}, the MARK rules, and
                        the kill switch’s block
                        {data.sqm ? tr(' and Smart Queue') : ''}
                        {tr('. The')}{' '}
                        <a href={`${href('firewall')}/rules`} className="font-medium link underline-offset-4">
                          {tr('Firewall page')}
                        </a>{' '}
                        {tr('labels its rules.')}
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
                    {tr('Remove the VPN')}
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
            <DialogTitle>{tr('Rename profile')}</DialogTitle>
            <DialogDescription>{tr('A short name for this server, like USA or France.')}</DialogDescription>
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
              {tr('Cancel')}
            </Button>
            <Button
              disabled={renameValue.trim() === '' || profiles === undefined || renameId === undefined}
              onClick={() => {
                if (profiles === undefined || renameId === undefined) return;
                setProfiles(renameProfile(profiles, renameId, renameValue));
                setRenameId(undefined);
              }}
            >
              {tr('Rename')}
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
            <DialogTitle>{tr('Remove the VPN?')}</DialogTitle>
            <DialogDescription>
              The WireGuard interface and its keys, its routing rules, its firewall zone, marks and kill switch
              {data?.sqm === true ? tr(', and its Smart Queue') : ''}{' '}
              {tr('are removed, and every device goes out directly. To pause the VPN, turn it off instead.')}
              {dirty ? tr(' Changes you haven’t saved are dropped too.') : ''}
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
                const changes = removal(data);
                const banipGlobal = data.present.banip?.find((section) => section['.name'] === 'global');
                restartBanip.current =
                  changes.some((change) => change.config === 'banip') && str(banipGlobal, 'ban_enabled') === '1';
                void apply(
                  changes,
                  withSqmSync(changes, {
                    note: tr(
                      'Deleted the VPN’s interface and keys, its routing rules, its firewall zone and rules. Every device goes out directly.',
                    ),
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
              {tr('Remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
