// Fan & Lights: what is on the case of the router. Each card shows only where the router has it.
import { type ReactElement, useState } from 'react';
import { CardHeading } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Dot } from '@/features/dashboard/widget';
import { usePoll } from '@/hooks/use-poll';
import { errorMessage } from '@/lib/utils';
import {
  ACTION_TEXT,
  ACTIONS,
  type Action,
  type Controls,
  getControls,
  type QuietHours,
  type QuietHoursSettings,
  setConnection,
  setLights,
  setQuietHours,
  setSwitch,
  type SideSwitch,
  switchText,
} from './api';
import { FanCard } from './fan-card';
import { feature } from './feature';

// a switch in a form has a hidden input beside it, so its row does not see a lone switch and puts it below the label
const SWITCH_ROW = '@max-[40rem]:grid-cols-[minmax(0,1fr)_auto] @max-[40rem]:gap-4';

const BLINK = 'motion-safe:animate-[mf-fade-in_1s_steps(2,jump-none)_infinite]';

function hoursChanged(next: QuietHoursSettings, saved: QuietHoursSettings): boolean {
  return (
    next.enabled !== saved.enabled ||
    (next.enabled && (next.from !== saved.from || next.until !== saved.until || next.blink !== saved.blink))
  );
}

function QuietHoursFields({
  saved,
  lightsOn,
  onDone,
}: {
  saved: QuietHours;
  lightsOn: boolean;
  onDone: (c: Controls) => void;
}): ReactElement {
  const [draft, setDraft] = useState<QuietHoursSettings>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const current = draft ?? saved;
  const { enabled, from, until, blink } = current;
  const dirty = hoursChanged(current, saved);
  const edit = (next: Partial<QuietHoursSettings>): void => {
    const edited = { enabled, from, until, blink, ...next };
    setDraft(hoursChanged(edited, saved) ? edited : undefined);
    setFailed(undefined);
  };
  const save = async (): Promise<void> => {
    if (enabled && from === until) {
      setFailed('Choose different start and end times.');
      return;
    }
    setBusy(true);
    setFailed(undefined);
    try {
      onDone(
        await setQuietHours(
          enabled ? { enabled, from, until, blink } : { enabled, from: saved.from, until: saved.until, blink: saved.blink },
        ),
      );
      setDraft(undefined);
    } catch (err: unknown) {
      setFailed(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-3 border-y py-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty && !busy) void save();
      }}
    >
      <Field id="controls-quiet-hours" label="Do not disturb" className={SWITCH_ROW}>
        <Switch
          id="controls-quiet-hours"
          checked={enabled}
          disabled={busy || !lightsOn}
          onCheckedChange={(next) => {
            edit({ enabled: next });
          }}
        />
      </Field>
      {enabled && lightsOn && (
        <>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['from', 'From', from],
                ['until', 'Until', until],
              ] as const
            ).map(([name, label, value]) => (
              <label key={name} className="flex min-w-0 flex-col gap-1 text-sm">
                {label}
                <Input
                  type="time"
                  required
                  value={value}
                  disabled={busy}
                  onChange={(e) => {
                    edit({ [name]: e.target.value });
                  }}
                />
              </label>
            ))}
          </div>
          <Field
            id="controls-quiet-alerts"
            label="Blink for connection problems"
            hint="White: no internet. Blue: VPN not responding."
            className={SWITCH_ROW}
          >
            <Switch
              id="controls-quiet-alerts"
              checked={blink}
              disabled={busy}
              onCheckedChange={(next) => {
                edit({ blink: next });
              }}
            />
          </Field>
          {saved.legacyTasks === true && (
            <p className="text-sm text-muted-foreground">
              Review your existing light schedules in <a href="#/schedules">Scheduled Tasks</a>.
            </p>
          )}
        </>
      )}
      {(enabled || dirty) && lightsOn && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {saved.active ? `Do not disturb is active until ${saved.until}.` : 'Every day · Router’s local time'}
          </p>
          <Button type="submit" size="sm" disabled={busy || !dirty}>
            Save
          </Button>
        </div>
      )}
      {failed !== undefined && (
        <p role="alert" className="text-sm text-destructive">
          {failed}
        </p>
      )}
    </form>
  );
}

function LightsCard({
  lights,
  onDone,
}: {
  lights: NonNullable<Controls['lights']>;
  onDone: (c: Controls) => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  // Do not disturb takes care of the night, so what depends on the lights waits until they are on
  const fixed = !lights.on && lights.quietHours !== undefined;
  const save = (change: typeof setLights, next: boolean): void => {
    setBusy(true);
    setFailed(undefined);
    change(next)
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
      <CardHeading title="Lights" />
      <CardContent className="flex flex-col gap-4">
        <Field
          id="controls-lights"
          label="Lights on the router"
          {...explain('Off keeps them dark, also after a restart. They still blink while the router starts.', [
            'system.@system[0].leds_off',
          ])}
          status={fixed && 'Turn them on to change the settings below.'}
        >
          <Switch
            id="controls-lights"
            checked={lights.on}
            disabled={busy}
            onCheckedChange={(next) => {
              save(setLights, next);
            }}
          />
        </Field>
        {lights.quietHours !== undefined ? (
          <QuietHoursFields key={String(lights.on)} saved={lights.quietHours} lightsOn={lights.on} onDone={onDone} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Dark only at night? <a href="#/schedules">Scheduled Tasks</a> can turn them off and on at set times.
          </p>
        )}
        {lights.connection !== null && (
          <>
            <Field id="controls-connection" label="Show the connection status">
              <Switch
                id="controls-connection"
                checked={lights.connection}
                disabled={busy || fixed}
                onCheckedChange={(next) => {
                  save(setConnection, next);
                }}
              />
            </Field>
            <ul aria-label="Connection status" className="grid gap-1 text-sm text-muted-foreground">
              {[
                ['White – Internet without the VPN', 'bg-white'],
                ['Blue – Internet through the VPN', 'bg-led-blue'],
                ['Blinking white – No Internet', `bg-white ${BLINK}`],
                ['Blinking blue – The VPN doesn’t answer', `bg-led-blue ${BLINK}`],
              ].map(([text, look]) => (
                <li key={text} className="flex items-start gap-2">
                  <Dot tone="off" className={`mt-1.5 size-2.5 ${look}`} />
                  {text}
                </li>
              ))}
            </ul>
          </>
        )}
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
      <CardHeading title="Switch on the side" />
      <CardContent className="flex flex-col gap-4">
        <Field
          id="controls-switch"
          label="It turns on and off"
          {...explain(
            'The router follows the switch right away, and again after each restart. Wi-Fi leaves the connection to a hotel or phone alone, and turns back on only what the switch turned off.',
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
              <SelectItem value="nothing">Nothing</SelectItem>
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
            Swap the two sides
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
  const done = (updated?: Controls): void => {
    setLast(updated ?? data);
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
          {now.lights !== null && <LightsCard lights={now.lights} onDone={done} />}
          {now.fan !== null && (
            <FanCard
              key={now.fan.temps.join(' ')}
              fan={now.fan}
              onSaved={() => {
                done();
              }}
            />
          )}
          {now.switch === null && now.lights === null && now.fan === null && (
            <p className="text-sm text-muted-foreground">This router has no fan, lights, or switch that LinkWRT can set.</p>
          )}
        </div>
      )}
    </>
  );
}
