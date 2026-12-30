// The fan: at which CPU temperature it goes to each of its three speeds. The
// kernel runs it (features/tuning/bin/fan.uc). A router without a fan has no card.
import { type ReactElement, useState } from 'react';
import { CardHeading } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatNumber } from '@/lib/format';
import { errorMessage } from '@/lib/utils';
import { type Fan, FAN_SPEEDS, fanError, fanModeOf, fanModes, saveFan } from './fan';

export function FanCard({ fan, onSaved }: { fan: Fan; onSaved: (fan: Fan) => void }): ReactElement {
  const saved = fan.temps.map(String);
  const modes = fanModes(fan.own);
  const [edit, setEdit] = useState<{ mode: string; temps: string[] }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const form = edit ?? { mode: fanModeOf(fan.temps, fan.own), temps: saved };
  const invalid = fanError(form.temps, fan.own);
  const dirty = form.temps.join(' ') !== saved.join(' ');
  const save = async (): Promise<void> => {
    setBusy(true);
    setFailed(undefined);
    try {
      onSaved(await saveFan(form.temps.map(Number)));
      setEdit(undefined);
    } catch (err) {
      setFailed(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeading
        title="Fan"
        action={
          <Badge variant={(fan.level ?? 0) > 0 ? 'info' : 'outline'} className="tabular">
            {(fan.level ?? 0) > 0 ? (FAN_SPEEDS[(fan.level ?? 1) - 1] ?? 'On') : 'Off now'}
            {(fan.level ?? 0) > 0 && (fan.rpm ?? 0) > 0 && ` · ${formatNumber(fan.rpm ?? 0)} rpm`}
          </Badge>
        }
      />
      <CardContent className="flex flex-col gap-4">
        <Field
          id="fan-mode"
          label="Cooling"
          {...explain(
            'Fan speed depends on CPU temperature. The Cooler and Coolest presets start the fan earlier and may increase noise. Custom thresholds can’t exceed the factory settings.',
            ['milkflint.tuning.fan'],
            { recommended: 'Quiet' },
          )}
        >
          <Select
            value={form.mode}
            disabled={busy}
            onValueChange={(mode) => {
              setFailed(undefined);
              setEdit({ mode, temps: modes.find((m) => m.id === mode)?.temps.map(String) ?? form.temps });
            }}
          >
            <SelectTrigger id="fan-mode" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modes.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.label}
                </SelectItem>
              ))}
              <SelectItem value="own">Custom temperatures</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {form.mode === 'own' ? (
          <div className="grid gap-4 sm:grid-cols-3">
            {FAN_SPEEDS.map((speed, i) => (
              <Field key={speed} id={`fan-${String(i)}`} label={`${speed} speed from`}>
                <div className="flex items-center gap-2">
                  <Input
                    id={`fan-${String(i)}`}
                    inputMode="numeric"
                    className="tabular"
                    value={form.temps[i] ?? ''}
                    disabled={busy}
                    aria-invalid={invalid !== undefined}
                    onChange={(e) => {
                      setEdit({ mode: 'own', temps: form.temps.map((t, n) => (n === i ? e.target.value.trim() : t)) });
                    }}
                  />
                  <span className="shrink-0 text-sm text-muted-foreground">°C</span>
                </div>
              </Field>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground tabular">
            {FAN_SPEEDS.map((speed, i) => `${speed} from ${form.temps[i] ?? ''} °C`).join(' · ')}
          </p>
        )}
        {invalid !== undefined && <p className="text-sm text-destructive">{invalid}</p>}
        {failed !== undefined && <p className="text-sm text-destructive">{failed}</p>}
        {dirty && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy || invalid !== undefined}
              onClick={() => {
                void save();
              }}
            >
              Save fan settings
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setEdit(undefined);
                setFailed(undefined);
              }}
            >
              Cancel
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
