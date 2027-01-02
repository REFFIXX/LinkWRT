// Wake on LAN on the page of a device: a small button, and a message that says
// where the packet went. Nobody can tell whether the computer woke up.
import { CheckCircle2Icon, PowerIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactElement, useEffect, useState } from 'react';
import { Toast, toastPlace } from '@/components/apply-status';
import { LOCALE } from '@/lib/locale';
import { UbusError, UbusStatus, UnreachableError } from '@/lib/ubus';
import { errorMessage } from '@/lib/utils';
import { RowButton } from '../firewall/table-parts';
import type { ClientsData, Device } from './api';
import { wakeDevice } from './devices-api';
import { placeLabel } from './model';

export function WakeButton({
  device,
  vlanLabels,
  hidden,
}: {
  device: Device;
  vlanLabels: ClientsData['vlanLabels'];
  /** The sheet is open or a save runs: its button and its result are in the corner of the message. */
  hidden: boolean;
}): ReactElement {
  const saved = device.reservation !== undefined;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ title: string; text: string; success: boolean; duration: number }>();
  if (hidden && message !== undefined) setMessage(undefined);
  useEffect(() => {
    if (message === undefined) return;
    const timer = window.setTimeout(() => {
      setMessage(undefined);
    }, message.duration);
    return () => {
      window.clearTimeout(timer);
    };
  }, [message]);

  async function wake(): Promise<void> {
    setBusy(true);
    setMessage(undefined);
    try {
      const networks = await wakeDevice(device.mac);
      const where = new Intl.ListFormat(LOCALE).format(networks.map((n) => placeLabel(n, vlanLabels) ?? n));
      setMessage({
        title: 'Wake on LAN packet sent',
        text: `On ${where}. It wakes a computer on a cable that has Wake on LAN turned on.`,
        success: true,
        duration: saved ? 6000 : 12000,
      });
    } catch (err) {
      const lost = err instanceof UnreachableError || (err instanceof UbusError && err.code === UbusStatus.timeout);
      setMessage({
        title: lost ? 'No answer' : 'Could not send it',
        text: lost ? 'The router did not answer. The packet may have been sent.' : errorMessage(err),
        success: false,
        duration: 6000,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <RowButton label="Wake up (Wake on LAN)" icon={PowerIcon} disabled={busy || hidden} onClick={() => void wake()} />
      {!hidden && message !== undefined && (
        <div className={toastPlace}>
          <Toast
            tone={message.success ? 'success' : 'destructive'}
            icon={message.success ? <CheckCircle2Icon /> : <TriangleAlertIcon />}
            title={message.title}
            onClose={() => {
              setMessage(undefined);
            }}
          >
            {message.success && !saved
              ? `${message.text} Save it in Name and address, or the router can forget it.`
              : message.text}
          </Toast>
        </div>
      )}
    </>
  );
}
