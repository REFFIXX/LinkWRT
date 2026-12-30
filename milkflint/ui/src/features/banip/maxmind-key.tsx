import { tr } from '@/lib/i18n';
// The MaxMind account ID and license key live with country blocking. The same download
// also fills the country database Firewall Log reads. The key is stored by
// milkflint.firewalllog and is never returned.
import { type ReactElement, useEffect, useState } from 'react';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { loadLogStatus, setMaxMindKey, updateGeo } from '@/features/firewall-log/api';
import { useLoad } from '@/hooks/use-load';

const BUSY_STATES = new Set(['running', 'downloading', 'validating', 'applying', 'queued', 'busy']);

function updateBusy(state: string | undefined): boolean {
  return state !== undefined && BUSY_STATES.has(state);
}

export function MaxMindKey({ source }: { source: 'ipdeny' | 'maxmind' }): ReactElement {
  const geo = useLoad(() => loadLogStatus().catch(() => null));
  const status = geo.data === null ? undefined : geo.data;
  const reload = geo.reload;
  const [typedAccount, setTypedAccount] = useState<string>();
  const [licenseKey, setLicenseKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const downloading = updateBusy(status?.update_state);
  const finished =
    status?.update_state === 'complete' ||
    status?.update_state === 'done' ||
    status?.update_state === 'error' ||
    status?.update_state === 'failed';

  useEffect(() => {
    if (!downloading) return;
    const timer = window.setInterval(() => {
      reload();
    }, 3000);
    return () => {
      window.clearInterval(timer);
    };
  }, [reload, downloading]);

  const account = typedAccount ?? status?.account ?? '';
  const saved = status?.has_key === true;
  const clearing = account.trim() === '' && licenseKey.trim() === '';
  // MaxMind takes the two only together
  const missing = clearing
    ? ''
    : account.trim() === ''
      ? 'Enter your account ID too: MaxMind wants both.'
      : licenseKey.trim() === '' && !saved
        ? 'Enter your license key too: MaxMind wants both.'
        : '';

  const statusText =
    (downloading || finished) && (status?.update_message ?? '') !== ''
      ? (status?.update_message ?? '')
      : note !== ''
        ? note
        : (status?.update_message ?? '');

  return (
    <div className="flex flex-col gap-3">
      <Field
        id="banip-maxmind-account"
        label={tr('MaxMind account ID')}
        hint={tr('The number on your MaxMind account page, where you also make a license key. An account is free.')}
        status={saved && status.account === '' ? 'Your key is saved. MaxMind now wants the account ID too.' : undefined}
      >
        <Input
          id="banip-maxmind-account"
          inputMode="numeric"
          autoComplete="off"
          value={account}
          placeholder="123456"
          className="max-w-48 tabular"
          onChange={(event) => {
            setTypedAccount(event.target.value);
          }}
        />
      </Field>
      <Field
        id="banip-maxmind"
        label={tr('MaxMind license key')}
        hint={tr(
          'The key stays on the router and is never shown again. To remove it, empty both fields and save. Firewall Log also uses it for country names.',
        )}
        status={
          source === 'maxmind'
            ? 'Country rules use MaxMind GeoLite2 (inbound only). Save your account ID and key, then download.'
            : 'Only for MaxMind. ipdeny needs no account.'
        }
      >
        <div className="flex items-center gap-2">
          <Input
            id="banip-maxmind"
            type="password"
            autoComplete="off"
            value={licenseKey}
            placeholder={status?.has_key === true ? tr('Saved. Enter a new key to replace it.') : tr('License key')}
            onChange={(event) => {
              setLicenseKey(event.target.value);
            }}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy || missing !== '' || (clearing && !saved && (status?.account ?? '') === '')}
            onClick={() => {
              setBusy(true);
              setNote('');
              void setMaxMindKey(account, licenseKey)
                .then((wrong) => {
                  if (wrong !== '') {
                    setNote(wrong);
                    return;
                  }
                  setLicenseKey('');
                  setTypedAccount(undefined);
                  setNote(clearing ? tr('The account and the key were removed.') : tr('Saved on the router.'));
                  geo.reload();
                })
                .catch(() => {
                  setNote('The key could not be saved.');
                })
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            {tr('Save')}
          </Button>
        </div>
      </Field>
      {missing !== '' && <p className="text-xs text-muted-foreground">{missing}</p>}
      <div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || downloading}
          onClick={() => {
            setBusy(true);
            setNote('');
            void updateGeo()
              .then(() => {
                setNote(tr('The download has started.'));
                geo.reload();
              })
              .catch(() => {
                setNote(tr('The download could not be started.'));
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          {tr('Download country data')}
        </Button>
      </div>
      {status?.zones === true && <p className="text-xs text-muted-foreground">{tr('Database ready.')}</p>}
      {statusText !== '' && <p className="text-xs text-muted-foreground">{statusText}</p>}
    </div>
  );
}
