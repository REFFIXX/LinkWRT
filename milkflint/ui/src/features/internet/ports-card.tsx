import { tr } from '@/lib/i18n';
// The router's ports on the Internet page: role, the speed each is
// built for, the link that is up now, and which port is the internet port.
import { type ReactElement, useState } from 'react';
import { CardHeading } from '@/components/card-heading';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLoad } from '@/hooks/use-load';
import { getBuiltinPorts, type NetworkDevice, type NetworkInterface } from '@/lib/api/network';
import { factoryWan, useDevice } from '@/lib/device';
import { cn, errorMessage } from '@/lib/utils';
import { byCase, portList, portsOf, speedText } from '../dashboard/ports';
import { SECOND } from './second-port';

/** What a port can become: the internet port, the second line, or a LAN port again. */
export type PortUse = 'internet' | 'backup' | 'lan';

const QUESTION: Record<
  PortUse,
  { title: (port: string) => string; body: (port: string, sqm: boolean, spare: boolean) => string; yes: string }
> = {
  internet: {
    title: (port) => tr('{0} becomes the internet port', port),
    body: (port, sqm, spare) =>
      tr(
        '{0} The port it’s in now becomes a LAN port, so a cable left there connects your provider’s line to your home network. A provider VLAN{1} and the MAC address your provider knows move along.{2}',
        spare
          ? tr('Move the internet cable to {0} right after this.', port)
          : tr('This router has one LAN port. Right after this, let the two cables change places.'),
        sqm ? tr(' and Smart Queue') : '',
        spare ? tr(' If this computer is on {0}, plug it into another LAN port first.', port) : '',
      ),
    yes: 'Use this port',
  },
  backup: {
    title: (port) => tr('{0} becomes a second internet line', port),
    body: (port) =>
      tr(
        'Plug your second modem or router into {0}. When the main internet stops answering, the router moves to this line, and back when the main one works again. You can always open the second modem’s own page from your home network. If this computer is on {1}, plug it into another LAN port first.',
        port,
        port,
      ),
    yes: 'Use as backup',
  },
  lan: {
    title: (port) => tr('{0} becomes a LAN port again', port),
    body: (port) =>
      tr(
        'Unplug the second modem from {0} first. Left there, it is connected to your home network. The router then has only its main internet line.',
        port,
      ),
    yes: 'Back to LAN',
  },
};

export function InternetPorts({
  devices,
  interfaces,
  busy,
  sqmOn,
  onUsePort,
}: {
  devices: Readonly<Record<string, NetworkDevice>> | undefined;
  interfaces: readonly NetworkInterface[] | undefined;
  busy: boolean;
  sqmOn: boolean;
  onUsePort: (device: string, use: PortUse) => Promise<boolean>;
}): ReactElement {
  const builtin = useLoad(() => getBuiltinPorts().catch(() => []));
  const board = builtin.data ?? [];
  const wan = interfaces?.find((i) => i.interface === 'wan');
  const ports = portsOf(portList(board, devices ?? {}, wan), devices ?? {}, interfaces ?? [], () => undefined).sort(byCase);
  const numbered = ports.some((p) => p.casePort !== undefined);
  const wedges = useDevice()?.quirks.includes('wan-needs-power-cycle') === true;
  const [chosen, setChosen] = useState<{ device: string; use: PortUse }>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const second = interfaces?.find((i) => i.interface === SECOND);
  const text = chosen === undefined ? undefined : QUESTION[chosen.use];
  const label = ports.find((port) => port.device === chosen?.device)?.label ?? tr('This port');
  // a small router has one LAN port: the two cables change places
  const spare = ports.some((p) => !p.wan && p.device !== chosen?.device && board.some((b) => b.device === p.device));

  return (
    <Card>
      <CardHeading
        title={tr('Ports')}
        description={tr(
          '{0}Any of these ports can be the internet port, or a second line that takes over when the internet fails.',
          numbered ? tr('The numbers are those on the case. ') : '',
        )}
      />
      <CardContent className="flex flex-col gap-4">
        {devices === undefined ? (
          <p className="text-sm text-muted-foreground">{tr('Reading the ports…')}</p>
        ) : (
          <ul className="flex flex-col divide-y border-y">
            <li className="hidden py-2 text-xs text-muted-foreground sm:grid sm:grid-cols-[3rem_minmax(0,1.4fr)_6rem_9rem_minmax(0,1fr)_9rem] sm:gap-3">
              <span>Port</span>
              <span>Name</span>
              <span>{tr('Role')}</span>
              <span>{tr('Rated')}</span>
              <span>{tr('Link')}</span>
              <span />
            </li>
            {ports.map((p) => {
              const wedged = wedges && p.device === factoryWan() && p.link && p.mbit === undefined;
              const known = board.some((b) => b.device === p.device);
              const backup = second?.device === p.device;
              const ask = (use: PortUse): void => {
                setError(undefined);
                setChosen({ device: p.device, use });
              };
              return (
                <li
                  key={p.device}
                  className="grid gap-2 py-3 sm:grid-cols-[3rem_minmax(0,1.4fr)_6rem_9rem_minmax(0,1fr)_9rem] sm:items-center sm:gap-3"
                >
                  <span className="font-medium tabular">
                    {p.casePort === undefined ? '–' : String(p.casePort).padStart(2, '0')}
                  </span>
                  <span>
                    <span className="block font-medium">{p.label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.device}
                      {p.chip === undefined ? '' : ` · ${p.chip}`}
                    </span>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {p.wan ? 'Internet' : backup ? tr('Backup') : 'LAN'}
                    {backup && (
                      <span className="block text-xs">
                        {second.up ? tr('Ready') : p.link ? tr('No address yet') : tr('No cable')}
                      </span>
                    )}
                  </span>
                  <span className="text-sm tabular">
                    {p.maxMbit === undefined ? tr('Speed not rated') : tr('Up to {0}', speedText(p.maxMbit))}
                  </span>
                  <span className={cn('text-sm tabular', wedged && 'text-foreground')}>
                    {!p.link
                      ? tr('No link')
                      : p.mbit === undefined
                        ? tr('Link, no speed')
                        : `${speedText(p.mbit)}${p.half ? ', half duplex' : ''}`}
                    {wedged ? tr('. If it doesn’t work, turn the router off and on.') : ''}
                  </span>
                  {p.wan || !known ? (
                    <span />
                  ) : (
                    <span className="flex flex-col gap-2 sm:items-stretch">
                      {backup ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy || saving}
                          onClick={() => {
                            ask('lan');
                          }}
                        >
                          {tr('Back to LAN')}
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy || saving}
                            onClick={() => {
                              ask('internet');
                            }}
                          >
                            {tr('Use as internet')}
                          </Button>
                          {second === undefined && wan !== undefined && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy || saving}
                              onClick={() => {
                                ask('backup');
                              }}
                            >
                              {tr('Use as backup')}
                            </Button>
                          )}
                        </>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      <Dialog
        open={chosen !== undefined}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setChosen(undefined);
            setError(undefined);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{text?.title(label)}</DialogTitle>
            <DialogDescription>{text?.body(label, sqmOn, spare)}</DialogDescription>
          </DialogHeader>
          {error !== undefined && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => {
                setChosen(undefined);
                setError(undefined);
              }}
            >
              {tr('Cancel')}
            </Button>
            <Button
              disabled={saving || chosen === undefined}
              onClick={() => {
                if (chosen === undefined) return;
                setSaving(true);
                setError(undefined);
                void onUsePort(chosen.device, chosen.use)
                  .then((ok) => {
                    if (ok) setChosen(undefined);
                    else setError(tr('The port was not changed. Check the status message above.'));
                  })
                  .catch((err: unknown) => {
                    setError(errorMessage(err));
                  })
                  .finally(() => {
                    setSaving(false);
                  });
              }}
            >
              {saving ? tr('Saving…') : text?.yes}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
