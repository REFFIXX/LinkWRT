// What a person sees of the automatic undo (lib/undo): nothing while the
// router answers, a countdown when it doesn't, and word of a change that the
// router took back.
import { FlaskConicalIcon, LoaderCircleIcon, Undo2Icon } from 'lucide-react';
import { type ReactElement, useEffect, useState } from 'react';
import { Toast } from '@/components/apply-status';
import { Button } from '@/components/ui/button';
import { dismissUndone, endTrial, keepTrial, timeLeft, undoneText, useUndo } from '@/lib/undo';

export function UndoNotice(): ReactElement | null {
  const undo = useUndo();
  const [now, setNow] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);
  const counting = undo.phase === 'lost' || undo.phase === 'trial';
  useEffect(() => {
    if (!counting) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      window.clearInterval(timer);
    };
  }, [counting]);
  if (undo.phase === 'idle') return null;
  const left = undo.phase === 'undone' ? 0 : undo.until - now;
  const act = (what: () => Promise<void>): void => {
    setFailed(false);
    what().catch(() => {
      setFailed(true);
    });
  };
  return (
    <div data-undo-notice="" className="pointer-events-none fixed inset-x-4 bottom-24 z-[61] flex justify-end sm:inset-x-6">
      {undo.phase === 'undone' ? (
        <Toast tone="warning" icon={<Undo2Icon />} title="Previous settings restored" onClose={dismissUndone}>
          {undo.trial
            ? 'The confirmation period expired before you saved the changes.'
            : `The router restored the previous ${undoneText(undo.configs)} settings because it became unreachable after the change.`}
        </Toast>
      ) : undo.phase === 'trial' && !undo.ending && left > 0 ? (
        <Toast tone="info" icon={<FlaskConicalIcon />} title="Confirm your changes">
          <p>
            Check your connection. The router will restore the previous settings in{' '}
            <span className="font-medium tabular">{timeLeft(left)}</span>.
            {failed && <span className="text-destructive"> No response from the router. Try again.</span>}
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                act(keepTrial);
              }}
            >
              Keep changes
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                act(endTrial);
              }}
            >
              Undo now
            </Button>
          </div>
        </Toast>
      ) : undo.phase === 'lost' && left > 0 ? (
        <Toast tone="warning" icon={<LoaderCircleIcon className="animate-spin" />} title="Connection to the router lost">
          {undo.wifi
            ? 'If you changed the Wi-Fi settings, reconnect now. The router will restore the previous settings in'
            : 'If the router remains unreachable, it will restore the previous settings in'}{' '}
          <span className="font-medium tabular">{timeLeft(left)}</span>.
        </Toast>
      ) : (
        <Toast tone="info" icon={<LoaderCircleIcon className="animate-spin" />} title="Restoring previous settings…">
          The router is restoring the previous settings. Reconnect to your previous network if this device doesn’t reconnect
          automatically.
        </Toast>
      )}
    </div>
  );
}
