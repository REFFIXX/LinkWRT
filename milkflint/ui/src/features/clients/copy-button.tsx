import { CheckIcon, CopyIcon } from 'lucide-react';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { announce } from '@/lib/announce';
import { tryCopy } from '@/lib/copy-text';

export function CopyButton({ text, what }: { text: string; what: string }): ReactElement {
  const [result, setResult] = useState<'copied' | 'failed'>();
  const timer = useRef<number | undefined>(undefined);
  const lastCopy = useRef<Promise<boolean> | undefined>(undefined);
  const label = `Copy ${what}`;

  useEffect(() => {
    return () => {
      lastCopy.current = undefined;
      window.clearTimeout(timer.current);
    };
  }, []);

  async function copy(): Promise<void> {
    window.clearTimeout(timer.current);
    setResult(undefined);
    const attempt = tryCopy(text);
    lastCopy.current = attempt;
    const copied = await attempt;
    if (lastCopy.current !== attempt) return;
    setResult(copied ? 'copied' : 'failed');
    announce(copied ? 'Copied' : 'Not copied');
    timer.current = window.setTimeout(() => {
      setResult(undefined);
    }, 2000);
  }

  return (
    <Button
      variant="ghost"
      className="h-6 min-w-6 px-1 text-xs focus-visible:-outline-offset-2"
      title={label}
      aria-label={label}
      onClick={() => {
        void copy();
      }}
    >
      {result === 'failed' ? 'Not copied' : result === 'copied' ? <CheckIcon /> : <CopyIcon />}
    </Button>
  );
}
