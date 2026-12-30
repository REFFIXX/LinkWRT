import { LoaderCircleIcon, PlusIcon, RefreshCwIcon, ShieldCheckIcon, Trash2Icon } from 'lucide-react';
import { type ReactElement, useCallback, useState } from 'react';
import { ApplyStatus } from '@/components/apply-status';
import { CardHeading } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/layout/page-header';
import { NeedsPackage } from '@/components/needs-package';
import { Note } from '@/components/note';
import { FormSkeleton, LoadError } from '@/components/page-states';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useApply } from '@/hooks/use-apply';
import { useLoad } from '@/hooks/use-load';
import { call } from '@/lib/ubus';
import {
  blank,
  changes,
  type Loaded,
  type Provider,
  readForm,
  type Service,
  type ServiceForm,
  servicesReply,
  valid,
  value,
} from './model';

function loadServices(): Promise<Loaded> {
  return call('milkflint.dynamic_dns', 'get', {}, servicesReply);
}

function enabled(s: Service): boolean {
  return value(s, 'enabled') === '1';
}

export function DynamicDnsPage(): ReactElement {
  const { data: loaded, error, loading, reload } = useLoad(loadServices);
  const data = loaded?.services;
  const [edit, setEdit] = useState<ServiceForm>();
  const [originalEdit, setOriginalEdit] = useState<ServiceForm>();
  const [editingExisting, setEditingExisting] = useState(false);
  const [remove, setRemove] = useState<string>();
  const applied = useCallback(() => {
    setEdit(undefined);
    setOriginalEdit(undefined);
    reload();
  }, [reload]);
  const { state, apply } = useApply(applied);
  const form = edit ?? blank;
  const existing = editingExisting;
  const duplicate = data?.some((s) => value(s, '.name') === form.name.trim()) ?? false;
  const issue = edit === undefined ? undefined : valid(form, existing, duplicate);
  const modified = edit !== undefined && JSON.stringify(edit) !== JSON.stringify(originalEdit);
  const dirty = edit !== undefined && (!existing || modified);
  const set = <K extends keyof ServiceForm>(key: K, v: ServiceForm[K]): void => {
    setEdit((current) => ({ ...(current ?? blank), [key]: v }));
  };

  const save = (): void => {
    if (edit === undefined || issue !== undefined) return;
    void apply(changes(form, existing));
  };

  const deleteService = (name: string): void => {
    void apply([{ op: 'delete', config: 'ddns', section: name }]);
  };

  const nextName = (): string => {
    let n = 1;
    while (data?.some((s) => value(s, '.name') === `ddns_${String(n)}`) ?? false) n++;
    return `ddns_${String(n)}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Dynamic DNS"
        description="Keep a hostname up to date when your public IP address changes."
        actions={
          <Button
            disabled={state.phase === 'applying' || loaded?.installed !== true}
            onClick={() => {
              setEditingExisting(false);
              const fresh = { ...blank, name: nextName() };
              setOriginalEdit(fresh);
              setEdit(fresh);
            }}
          >
            <PlusIcon /> Add service
          </Button>
        }
      />
      <ApplyStatus state={state} />
      <Note tone="warning" icon={<ShieldCheckIcon />} title="Dynamic DNS doesn’t open firewall ports">
        It makes the hostname lead to your router. Do not expose a private service without securing it.
      </Note>
      {error !== undefined && data === undefined ? (
        <LoadError error={error} retry={reload} />
      ) : loading || data === undefined ? (
        <FormSkeleton />
      ) : loaded?.installed === false ? (
        <NeedsPackage
          page="dynamic-dns"
          name="Dynamic DNS"
          what="It tells your provider the new address of your home each time it changes."
          onDone={reload}
        >
          <Note tone="info" icon={<RefreshCwIcon />}>
            This router’s image has no Dynamic DNS client (ddns-scripts). Upgrade to a LinkWRT release to get it.
          </Note>
        </NeedsPackage>
      ) : (
        <>
          <Card>
            <CardHeading title="Configured services" description="Create a separate service for each hostname and IP version." />
            <CardContent className="flex flex-col gap-3">
              {data.length === 0 ? (
                <p className="text-sm text-muted-foreground">No Dynamic DNS service yet.</p>
              ) : (
                data.map((s) => {
                  const name = value(s, '.name');
                  return (
                    <div key={name} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="font-medium">{value(s, 'domain', name)}</span>
                        <span className="text-xs text-muted-foreground">
                          {value(s, 'service_name', 'Provider not set')} · {value(s, 'use_ipv6') === '1' ? 'IPv6' : 'IPv4'} ·{' '}
                          {enabled(s) ? 'Enabled' : 'Paused'}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={state.phase === 'applying'}
                          onClick={() => {
                            setEditingExisting(true);
                            const initial = readForm(s);
                            setOriginalEdit(initial);
                            setEdit(initial);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={state.phase === 'applying'}
                          aria-label={`Remove ${value(s, 'domain', name)}`}
                          onClick={() => {
                            setRemove(name);
                          }}
                        >
                          <Trash2Icon />
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
          {edit !== undefined && (
            <Card>
              <CardHeading
                title={existing ? `Edit ${form.name}` : 'Add Dynamic DNS service'}
                description="Credentials stay on the router. This page never displays saved tokens."
              />
              <CardContent className="flex flex-col">
                <Field id="ddns-name" label="Service name" hint="A short, unique name for this service.">
                  <Input
                    id="ddns-name"
                    value={form.name}
                    disabled={existing}
                    onChange={(e) => {
                      set('name', e.target.value);
                    }}
                  />
                </Field>
                <Field id="ddns-provider" label="Provider" hint="The provider where you registered the hostname.">
                  <Select
                    value={form.provider}
                    onValueChange={(v) => {
                      set('provider', v as Provider);
                    }}
                  >
                    <SelectTrigger id="ddns-provider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cloudflare.com-v4">Cloudflare</SelectItem>
                      <SelectItem value="duckdns.org">DuckDNS</SelectItem>
                      <SelectItem value="no-ip.com">No-IP</SelectItem>
                      <SelectItem value="ovh.com">OVH (DynHost)</SelectItem>
                      <SelectItem value="dynv6.com">Dynv6</SelectItem>
                      <SelectItem value="dyndns.org">DynDNS</SelectItem>
                      <SelectItem value="custom">Other installed provider</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                {form.provider === 'custom' && (
                  <Field
                    id="ddns-custom-provider"
                    label="Provider ID"
                    hint="The service ID from the ddns-scripts provider list on this router."
                  >
                    <Input
                      id="ddns-custom-provider"
                      value={form.providerId}
                      onChange={(e) => {
                        set('providerId', e.target.value);
                      }}
                    />
                  </Field>
                )}
                <Field
                  id="ddns-domain"
                  label="Hostname"
                  hint={
                    form.provider === 'cloudflare.com-v4'
                      ? 'Enter host@zone, such as router@example.net. Use @example.net for the zone apex.'
                      : 'The full DNS record to update, such as router.example.net.'
                  }
                >
                  <Input
                    id="ddns-domain"
                    autoComplete="off"
                    value={form.domain}
                    onChange={(e) => {
                      set('domain', e.target.value);
                    }}
                  />
                </Field>
                <Field
                  id="ddns-username"
                  label={form.provider === 'cloudflare.com-v4' ? 'Cloudflare authorization' : 'Username'}
                  hint={
                    form.provider === 'cloudflare.com-v4'
                      ? 'For an API token, enter Bearer. For the legacy Global API Key, enter the Cloudflare account email.'
                      : form.provider === 'duckdns.org'
                        ? 'DuckDNS needs only the token. You can leave this blank.'
                        : form.provider === 'ovh.com'
                          ? 'The name of the DynHost login, such as example.com-home. Make one in the OVH control panel, under Domain names, your domain, DynHost. It is not your OVH account.'
                          : 'The account name required by this provider.'
                  }
                >
                  <Input
                    id="ddns-username"
                    autoComplete="username"
                    value={form.username}
                    onChange={(e) => {
                      set('username', e.target.value);
                    }}
                  />
                </Field>
                <Field
                  id="ddns-password"
                  label={form.passwordSet ? 'Replace provider token' : 'Provider token or password'}
                  hint={
                    form.passwordSet
                      ? 'Leave blank to keep the saved credential.'
                      : 'Use a token that can update only this DNS record.'
                  }
                >
                  <div className="flex flex-col gap-2">
                    <Input
                      id="ddns-password"
                      type="password"
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(e) => {
                        set('password', e.target.value);
                        if (e.target.value !== '') set('clearPassword', false);
                      }}
                    />
                    {form.passwordSet && (
                      <div className="flex items-center gap-2 text-sm">
                        <Switch
                          aria-label="Remove the saved credential"
                          checked={form.clearPassword}
                          onCheckedChange={(v) => {
                            set('clearPassword', v);
                          }}
                        />
                        <span>Remove the saved credential</span>
                      </div>
                    )}
                  </div>
                </Field>
                <Field id="ddns-interface" label="Internet interface" hint="The connection whose address is watched.">
                  <Select
                    value={form.ipv6 ? 'wan6' : form.interface}
                    onValueChange={(v) => {
                      set('interface', v);
                      set('ipv6', v === 'wan6');
                    }}
                  >
                    <SelectTrigger id="ddns-interface">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="wan">WAN (IPv4)</SelectItem>
                      <SelectItem value="wan6">WAN6 (IPv6)</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field id="ddns-ipv6" label="Address family" hint="Use a separate service for IPv4 and for IPv6.">
                  <Select
                    value={form.ipv6 ? '6' : '4'}
                    onValueChange={(v) => {
                      const ipv6 = v === '6';
                      set('ipv6', ipv6);
                      set('interface', ipv6 ? 'wan6' : 'wan');
                    }}
                  >
                    <SelectTrigger id="ddns-ipv6">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="4">IPv4</SelectItem>
                      <SelectItem value="6">IPv6</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field
                  id="ddns-detection"
                  label="Address detection"
                  {...explain(
                    'Use the router interface if the WAN port has a public IP. Behind carrier-grade NAT, use the public address check, which asks an HTTPS service.',
                    ['ddns.@service.ip_source'],
                    { recommended: 'Router interface (when WAN has a public IP)' },
                  )}
                >
                  <Select
                    value={form.detect}
                    onValueChange={(v) => {
                      set('detect', v as ServiceForm['detect']);
                    }}
                  >
                    <SelectTrigger id="ddns-detection">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="network">Router interface</SelectItem>
                      <SelectItem value="web">Public address check</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field
                  id="ddns-check"
                  label="Check interval"
                  {...explain(
                    'How often to check for a new public address. Shorter intervals react faster, but providers may limit very frequent checks. The minimum is 5 minutes.',
                    ['ddns.@service.check_interval'],
                    { recommended: '10 minutes' },
                  )}
                >
                  <Input
                    id="ddns-check"
                    inputMode="numeric"
                    value={form.checkMinutes}
                    onChange={(e) => {
                      set('checkMinutes', e.target.value);
                    }}
                  />
                </Field>
                <Field
                  id="ddns-force"
                  label="Refresh interval"
                  {...explain(
                    'Sends an update even when the address has not changed, so free providers don’t expire your hostname.',
                    ['ddns.@service.force_interval'],
                    { recommended: '72 hours' },
                  )}
                >
                  <Input
                    id="ddns-force"
                    inputMode="numeric"
                    value={form.forceHours}
                    onChange={(e) => {
                      set('forceHours', e.target.value);
                    }}
                  />
                </Field>
                <Field
                  id="ddns-enabled"
                  label="Run automatically"
                  hint="Update when the internet address changes, and keep checking in the background."
                >
                  <Switch
                    id="ddns-enabled"
                    checked={form.enabled}
                    onCheckedChange={(v) => {
                      set('enabled', v);
                    }}
                  />
                </Field>
                {issue !== undefined && modified && (
                  <p role="alert" className="py-2 text-sm text-destructive">
                    {issue}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-3">
                  <Button onClick={save} disabled={!dirty || issue !== undefined || state.phase === 'applying'}>
                    {state.phase === 'applying' ? <LoaderCircleIcon className="animate-spin" /> : <RefreshCwIcon />}
                    {state.phase === 'applying' ? 'Saving…' : 'Save service'}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={state.phase === 'applying'}
                    onClick={() => {
                      setEdit(undefined);
                      setOriginalEdit(undefined);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
      <Dialog
        open={remove !== undefined}
        onOpenChange={(open) => {
          if (!open && state.phase !== 'applying') setRemove(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {remove}?</DialogTitle>
            <DialogDescription>This stops updates for the hostname and removes its saved credential.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={state.phase === 'applying'}
              onClick={() => {
                setRemove(undefined);
              }}
            >
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={state.phase === 'applying'}
              onClick={() => {
                if (remove !== undefined) deleteService(remove);
                setRemove(undefined);
              }}
            >
              Remove service
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
