// Signing in: LinkWRT's mark and name, the admin password, and what a new
// or reset router asks for (nothing: it has no password until one is set,
// so anyone on a cable can sign in meanwhile).
import { ArrowRightIcon, LoaderCircleIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactElement, type SyntheticEvent, useEffect, useState } from 'react';
import { Logo, Wordmark } from '@/components/layout/sidebar';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Note } from '@/components/note';
import { Button } from '@/components/ui/button';
import { setLanguage } from '@/lib/language';
import { language, tr, type Language, type Message } from '@/lib/i18n';
import { Input, inputClass } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type AccessRefusal, accessJustUsed, login, loginWithAccess } from '@/lib/session';
import { UbusError, UbusStatus, UnreachableError } from '@/lib/ubus';
import { errorMessage } from '@/lib/utils';

/** The web server's answer after ten wrong passwords (package/network/services/uhttpd/patches). */
const TOO_MANY = -32010;

/** What to say when Cloudflare Access did not sign the person in, or nothing where the password is the usual way in. */
function refusalText({ error, email }: AccessRefusal): string | undefined {
  switch (error) {
    case 'off':
    case 'none':
      return undefined;
    case 'unlisted':
      return tr(
        '{0} is not on this router’s list. Sign in with the admin password. You can add the address on the Cloudflare Tunnel page.',
        email ?? tr('Your address'),
      );
    case 'expired':
      return tr('Your Cloudflare sign-in has expired. Reload the page, or use the admin password.');
    case 'clock':
      return tr(
        'The router’s clock is behind, so it cannot check your Cloudflare sign-in yet. Use the admin password, or try again in a minute.',
      );
    case 'keys':
      return tr('The router could not get your team’s keys from Cloudflare. Sign in with the admin password.');
    case 'busy':
      return tr('The router could not open a session. Sign in with the admin password.');
    case 'invalid':
      return tr(
        'This Cloudflare sign-in does not match the team or the AUD tag saved on the router. Sign in with the admin password, then check them on the Cloudflare Tunnel page.',
      );
  }
}

/** Asks the router about the pass from Cloudflare Access. Most visitors have none, so it says nothing at first. */
function AccessCheck(): ReactElement {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSlow(true);
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      {slow && (
        <main className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex items-center gap-3">
            <Logo className="size-10 shrink-0" />
            <Wordmark className="text-xl" />
          </div>
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircleIcon className="size-4 animate-spin" />
            {tr('Signing you in with Cloudflare Access…')}
          </p>
        </main>
      )}
    </div>
  );
}

export function LoginPage({ reason }: { reason: 'expired' | 'logged-out' | undefined }): ReactElement {
  // signing out holds in this tab, also where the pass could not be taken away
  const [asking, setAsking] = useState(() => reason !== 'logged-out' && !accessJustUsed());
  const [refusal, setRefusal] = useState<AccessRefusal>();
  const [selected, setSelected] = useState<Language>(language);
  const [loading, setLoading] = useState(false);
  const [languageError, setLanguageError] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Message | { detail: string }>();

  useEffect(() => {
    if (!asking) return;
    const leave = new AbortController();
    void loginWithAccess(leave.signal).then((refused) => {
      if (leave.signal.aborted) return;
      setRefusal(refused);
      setAsking(false);
    });
    return () => {
      leave.abort();
    };
  }, [asking]);

  const submit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await login('root', password);
    } catch (err) {
      // a wrong password is rpcd's answer; uhttpd's own error means rpcd
      // (its session object) isn't there to ask
      if (err instanceof UbusError && err.rpcError === TOO_MANY)
        setError('Too many wrong passwords from this device. Wait a minute, then try again.');
      else if (err instanceof UbusError && err.rpcError !== undefined)
        setError("The router's sign-in service isn't answering. Restart the router, then try again.");
      else if (err instanceof UbusError && err.code === UbusStatus.permissionDenied) setError('Wrong password.');
      else if (err instanceof UnreachableError) setError('The router is not responding. Check the connection.');
      else setError({ detail: errorMessage(err) });
      setBusy(false);
    }
  };

  if (asking) return <AccessCheck />;

  const refused = refusal === undefined ? undefined : refusalText(refusal);
  const described = ['password-hint', error === undefined ? undefined : 'login-error'].filter((x) => x !== undefined).join(' ');

  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <main className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-3">
          <Logo className="size-10 shrink-0" />
          <div className="flex min-w-0 flex-col gap-1">
            <Wordmark className="text-xl" />
            <span className="text-sm leading-none text-muted-foreground">{tr('Smooth under load.')}</span>
          </div>
        </div>
        <form
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-5 rounded-xl border bg-card p-6 text-card-foreground shadow-xs"
        >
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold tracking-tight">{tr('Sign in')}</h1>
            {reason === 'expired' && (
              <p role="status" className="text-sm text-muted-foreground">
                {tr('Your session ended. Sign in again to continue.')}
              </p>
            )}
            {reason === 'logged-out' && <p className="text-sm text-muted-foreground">{tr('You’ve signed out.')}</p>}
          </div>
          {refused !== undefined && (
            <Note tone="warning" icon={<TriangleAlertIcon />} title={tr('You can’t sign in with Cloudflare Access')}>
              {refused}
            </Note>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="language">{tr('Language')}</Label>
            <select
              id="language"
              autoComplete="language"
              className={inputClass}
              value={selected}
              disabled={loading || busy}
              onChange={(event) => {
                const next = event.currentTarget.value === 'de' ? 'de' : 'en';
                setLoading(true);
                setLanguageError(false);
                void setLanguage(next)
                  .then(
                    () => {
                      setSelected(next);
                    },
                    () => {
                      setLanguageError(true);
                    },
                  )
                  .finally(() => {
                    setLoading(false);
                  });
              }}
            >
              <option lang="de" value="de">
                Deutsch
              </option>
              <option lang="en" value="en">
                English
              </option>
            </select>
            {languageError && <p role="alert">{tr('Could not load the language file. Reload the page and try again.')}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">{tr('Admin password')}</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              aria-invalid={error !== undefined}
              aria-describedby={described}
            />
            <p id="password-hint" className="text-xs text-muted-foreground">
              {tr('Sign in with the router administrator password.')}
            </p>
            {error !== undefined && (
              <p id="login-error" role="alert" className="text-sm font-medium text-destructive">
                {typeof error === 'string' ? tr(error) : error.detail}
              </p>
            )}
          </div>
          <Button type="submit" disabled={busy || loading}>
            {busy ? <LoaderCircleIcon className="animate-spin" /> : <ArrowRightIcon />}
            {tr('Sign in')}
          </Button>
          <div className="border-t pt-4">
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground select-none">
                {tr('New router or factory reset?')}
              </summary>
              <p className="mt-2 leading-relaxed">
                {tr(
                  'A new or freshly reset router has no password. Leave the box empty to sign in, then set an administrator password under Security → Router Access.',
                )}
              </p>
            </details>
          </div>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 text-sm">
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <a
              href="#/test-bench/join"
              className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground hover:underline"
            >
              {tr('Join a test bench')}
            </a>
          </span>
          <ThemeToggle className="w-28" />
        </div>
      </main>
    </div>
  );
}
