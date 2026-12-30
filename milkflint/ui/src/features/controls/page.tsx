// Fan & Lights: what is on the case of the router. Each card shows only where the router has it.
import { type ReactElement, useState } from 'react';
import { CardHeading } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { usePoll } from '@/hooks/use-poll';
import { errorMessage } from '@/lib/utils';
import {
  ACTION_TEXT,
  ACTIONS,
  type Action,
  type Controls,
  getControls,
  setLights,
  setSwitch,
  type SideSwitch,
  switchText,
} from './api';
import { FanCard } from './fan-card';
import { feature } from './feature';

function LightsCard({ on, onDone }: { on: boolean; onDone: (c: Controls) => void }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  return (
    <Card>
      <CardHeading title="Lights" />
      <CardContent className="flex flex-col gap-4">
        <Field
          id="controls-lights"
          label="Router LEDs"
          {...explain('This setting persists after a restart. The LEDs may still flash during startup.', [
            'system.@system[0].leds_off',
          ])}
        >
          <Switch
            id="controls-lights"
            checked={on}
            disabled={busy}
            onCheckedChange={(next) => {
              setBusy(true);
              setFailed(undefined);
              setLights(next)
                .then(onDone)
                .catch((err: unknown) => {
                  setFailed(errorMessage(err));
                })
                .finally(() => {
                  setBusy(false);
                });
            }}
          />
        </Field>
        <p className="text-sm text-muted-foreground">
          To turn the LEDs off overnight, use <a href="#/schedules">Scheduled Tasks</a> to set the off and on times.
        </p>
        {failed !== undefined && <p className="text-sm text-destructive">{failed}</p>}
      </CardContent>
    </Card>
  );
}

function SwitchCard({
  state,
  choices,
  onDone,
}: {
  state: SideSwitch;
  choices: Controls['choices'];
  onDone: (c: Controls) => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const save = (action: Action | null, swap: boolean): void => {
    setBusy(true);
    setFailed(undefined);
    setSwitch(action, swap)
      .then(onDone)
      .catch((err: unknown) => {
        setFailed(errorMessage(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Card>
      <CardHeading title="Side switch" />
      <CardContent className="flex flex-col gap-4">
        <Field
          id="controls-switch"
          label="Switch action"
          {...explain(
            'The switch position takes effect immediately and at startup. The Wi-Fi action leaves the wireless internet connection active and restores only the networks the switch disabled.',
            ['milkflint.controls.switch'],
            { recommended: 'VPN' },
          )}
        >
          <Select
            value={state.action ?? 'nothing'}
            disabled={busy}
            onValueChange={(v) => {
              save(ACTIONS.find((a) => a === v) ?? null, state.swap);
            }}
          >
            <SelectTrigger id="controls-switch" className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="nothing">No action</SelectItem>
              {ACTIONS.map((a) => (
                <SelectItem key={a} value={a} disabled={!choices[a] && state.action !== a}>
                  {ACTION_TEXT[a].label}
                  {!choices[a] && ACTION_TEXT[a].first !== undefined ? ` (${ACTION_TEXT[a].first})` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <p className="text-sm text-muted-foreground">{switchText(state)}</p>
        {state.action !== null && (
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            disabled={busy}
            onClick={() => {
              save(state.action, !state.swap);
            }}
          >
            Reverse switch positions
          </Button>
        )}
        {failed !== undefined && <p className="text-sm text-destructive">{failed}</p>}
      </CardContent>
    </Card>
  );
}

export function ControlsPage(): ReactElement {
  const [changes, setChanges] = useState(0);
  // asked again right after a change, and every few seconds: a person can move the switch
  const { data, error } = usePoll(getControls, 5000, String(changes));
  const [last, setLast] = useState<Controls>();
  const done = (): void => {
    setLast(data);
    setChanges((n) => n + 1);
  };
  const now = data ?? last;
  return (
    <>
      <PageHeader title={feature.title} description={feature.description} />
      {error !== undefined && now === undefined && <p className="text-sm text-destructive">{errorMessage(error)}</p>}
      {now === undefined && error === undefined && <Skeleton className="h-48" />}
      {now !== undefined && (
        <div className="flex flex-col gap-5">
          {now.switch !== null && <SwitchCard state={now.switch} choices={now.choices} onDone={done} />}
          {now.lights !== null && <LightsCard on={now.lights.on} onDone={done} />}
          {now.fan !== null && <FanCard key={now.fan.temps.join(' ')} fan={now.fan} onSaved={done} />}
          {now.switch === null && now.lights === null && now.fan === null && (
            <p className="text-sm text-muted-foreground">LinkWRT can’t control the fan, LEDs or side switch on this model.</p>
          )}
        </div>
      )}
    </>
  );
}
