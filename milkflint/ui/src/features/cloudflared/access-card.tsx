import { tr } from '@/lib/i18n';
// Signing in with Cloudflare Access: the switch, and the three settings the
// router checks a pass against. None of them is a secret, so they are shown.
import { CircleCheckIcon } from 'lucide-react';
import { type ReactElement, type SubmitEvent, useState } from 'react';
import { CardHeading } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { Note } from '@/components/note';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { LOCALE } from '@/lib/locale';
import { type Access, emailsIn, teamDomain } from './model';

export function AccessCard({
  access,
  busy,
  turn,
  save,
}: {
  access: Access;
  busy: boolean;
  turn: (on: boolean) => Promise<boolean>;
  /** True when the router saved them. */
  save: (settings: { team: string; aud: string; emails: string[] }) => Promise<boolean>;
}): ReactElement {
  // what was typed and is not saved yet; undefined shows what the router has
  const [team, setTeam] = useState<string>();
  const [aud, setAud] = useState<string>();
  const [emails, setEmails] = useState<string>();
  const changed = team !== undefined || aud !== undefined || emails !== undefined;
  const complete = access.team !== '' && access.aud !== '' && access.emails.length > 0;

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const saved = await save({
      team: teamDomain(team ?? access.team),
      aud: (aud ?? access.aud).trim().toLowerCase(),
      emails: emailsIn(emails ?? access.emails.join(', ')),
    });
    if (!saved) return;
    setTeam(undefined);
    setAud(undefined);
    setEmails(undefined);
  };

  return (
    <Card>
      <CardHeading
        title={tr('Sign in with Cloudflare Access')}
        description={tr('Skip the sign-in page when you open LinkWRT through the tunnel.')}
        action={<Badge variant={access.enabled ? 'success' : 'secondary'}>{access.enabled ? tr('On') : tr('Off')}</Badge>}
      />
      <CardContent>
        <Field
          id="access-on"
          label={tr('Sign in without a password')}
          {...explain(
            'Anyone on the list below who has signed in to Cloudflare Access goes straight to LinkWRT. This only works through the tunnel. The router checks that the sign-in comes from your Cloudflare team, was issued for this application and has not expired. If any of that is wrong, or you are at home, you sign in with the admin password as usual. Signing out of LinkWRT also signs you out of Cloudflare Access, including your team’s other applications.',
            ['milkflint.cloudflared.access'],
            { recommended: 'Off, unless you open this router through the tunnel' },
          )}
          status={complete ? undefined : 'Fill in and save the settings below first.'}
        >
          <Switch
            id="access-on"
            checked={access.enabled}
            disabled={busy || (!access.enabled && !complete)}
            onCheckedChange={(on) => {
              void turn(on);
            }}
          />
        </Field>
        <form onSubmit={(event) => void submit(event)}>
          <Field
            id="access-team"
            label={tr('Team domain')}
            {...explain(
              'Your Zero Trust team’s address. It is in the Cloudflare dashboard under Zero Trust, Settings. The router downloads your team’s public keys from there.',
              ['milkflint.cloudflared.access_team'],
            )}
          >
            <Input
              id="access-team"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={team ?? access.team}
              placeholder="your-team.cloudflareaccess.com"
              onChange={(event) => {
                setTeam(event.target.value);
              }}
            />
          </Field>
          <Field
            id="access-aud"
            label={tr('Application Audience (AUD) tag')}
            {...explain(
              'Identifies the Access application for this router. In the Cloudflare dashboard, go to Zero Trust, Access controls, Applications. Edit the application for this router and copy the tag from Additional settings. The tag is not secret. If you delete the application and create it again, it gets a new one.',
              ['milkflint.cloudflared.access_aud'],
            )}
          >
            <Input
              id="access-aud"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={aud ?? access.aud}
              placeholder={tr('64 letters and digits')}
              onChange={(event) => {
                setAud(event.target.value);
              }}
            />
          </Field>
          <Field
            id="access-emails"
            label={tr('Who can sign in')}
            {...explain(
              'Email addresses, separated by commas. Everyone on this list gets full control of the router. They also have to pass your policy in Cloudflare, so a policy that is too open does not let anyone else in. Service tokens do not work here because they have no email address.',
              ['milkflint.cloudflared.access_email'],
            )}
          >
            <Input
              id="access-emails"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={emails ?? access.emails.join(', ')}
              placeholder="you@example.com, partner@example.com"
              onChange={(event) => {
                setEmails(event.target.value);
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={busy || !changed}>
                {tr('Save')}
              </Button>
            </div>
          </Field>
        </form>
        {access.enabled && access.has_keys && (
          <Note tone="success" icon={<CircleCheckIcon />} title={tr('The router has the keys for {0}', access.team)}>
            {access.last_time > 0 &&
              tr(
                'Last sign-in: {0}, {1}',
                access.last_email,
                new Date(access.last_time * 1000).toLocaleString(LOCALE, {
                  dateStyle: 'medium',
                  timeStyle: 'medium',
                  hourCycle: 'h23',
                }),
              )}
          </Note>
        )}
      </CardContent>
    </Card>
  );
}
