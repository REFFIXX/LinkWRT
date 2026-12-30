// The login page of a hotel, a train or a café: the router asks through the joined network whether the
// internet answers. When that network wants a login first, one press lets this home reach its page.
import { DoorOpenIcon, LoaderCircleIcon } from 'lucide-react';
import { type ReactElement, useState } from 'react';
import { z } from 'zod';
import { Note } from '@/components/note';
import { Button } from '@/components/ui/button';
import { usePoll } from '@/hooks/use-poll';
import { href } from '@/lib/router';
import { call } from '@/lib/ubus';
import { errorMessage } from '@/lib/utils';

const loginSchema = z.object({
  state: z.enum(['none', 'offline', 'login', 'online']),
  ssid: z.string().nullable(),
  /** the login page, when that network named it */
  url: z.string().nullable(),
  /** a VPN of the router is on: nothing gets through it before the login */
  vpn: z.boolean(),
  /** for how many seconds the names still go to that network */
  open: z.number(),
});
export type Login = z.output<typeof loginSchema>;

const answer = z.union([loginSchema, z.object({ error: z.string() })]);
const getLogin = (): Promise<Login> => call('milkflint.wifilogin', 'status', {}, loginSchema);

async function change(method: 'open' | 'close'): Promise<void> {
  const r = await (method === 'open'
    ? call('milkflint.wifilogin', 'open', {}, answer)
    : call('milkflint.wifilogin', 'close', {}, answer));
  if ('error' in r) throw new Error('The router isn’t connected to this network. Wait for it to reconnect and try again.');
}

// any page does: that network puts its own in its place
const ANY_PAGE = 'http://detectportal.firefox.com/';
const loginPage = (url: string | null): string => (url !== null && /^https?:\/\//.test(url) ? url : ANY_PAGE);

export function WifiLogin(): ReactElement | null {
  const { data, refresh } = usePoll(getLogin, 5000);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  if (data?.state !== 'login') return null;
  const network = data.ssid ?? 'the Wi-Fi network';
  const press = async (method: 'open' | 'close'): Promise<void> => {
    setBusy(true);
    setFailed(undefined);
    try {
      await change(method);
      refresh();
    } catch (err) {
      setFailed(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const open = data.open > 0;
  return (
    <Note tone="warning" icon={<DoorOpenIcon />} title={`Sign in to ${network}`}>
      <div className="flex flex-col gap-2">
        <p>
          {open
            ? `Sign in on one device to connect the router. For up to ${String(Math.max(1, Math.ceil(data.open / 60)))} min, DNS requests go to ${network} without the router’s usual encryption or filtering. Normal DNS settings resume when internet access returns.`
            : 'Internet access requires sign-in. This temporary DNS change lets you open the sign-in page and leaves your saved settings intact.'}
        </p>
        {data.vpn && (
          <p>
            The VPN is active. Open{' '}
            <a href={href('vpn-client')} className="font-medium link">
              WireGuard Client
            </a>{' '}
            and disable the VPN until you’ve signed in.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {open ? (
            <>
              <Button asChild size="sm">
                <a href={loginPage(data.url)} target="_blank" rel="noopener noreferrer">
                  Open the sign-in page
                </a>
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void press('close')}>
                Stop
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" disabled={busy} onClick={() => void press('open')}>
              {busy && <LoaderCircleIcon className="animate-spin" />}
              Sign in…
            </Button>
          )}
        </div>
        {failed !== undefined && <p className="text-destructive">{failed}</p>}
      </div>
    </Note>
  );
}
