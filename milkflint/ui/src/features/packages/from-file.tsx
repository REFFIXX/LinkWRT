import { tr } from '@/lib/i18n';
// A package from a file: chosen, confirmed, uploaded, installed. The router keeps
// the file, and installs it again after an upgrade.
import { FileUpIcon, LoaderCircleIcon } from 'lucide-react';
import { type ReactElement, useRef, useState } from 'react';
import { z } from 'zod';
import { CardHeading } from '@/components/card-heading';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/lib/format';
import { call } from '@/lib/ubus';
import { uploadFile } from '@/lib/upload';
import { errorMessage } from '@/lib/utils';

const PACKAGE_PATH = '/tmp/milkflint-package.apk';
/** The router refuses more, and the upload goes to its memory. */
const MAX_BYTES = 64 * 1024 * 1024;

const replySchema = z.object({
  ok: z.boolean(),
  output: z.string().default(''),
  name: z.string().optional(),
  copy: z.boolean().optional(),
});

export interface Outcome {
  ok: boolean;
  title: string;
  output: string;
}

export function FromFileCard({ busy, onDone }: { busy: boolean; onDone: (outcome: Outcome) => void }): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState<number>();

  async function install(chosen: File): Promise<void> {
    setFile(undefined);
    if (chosen.size > MAX_BYTES) {
      onDone({ ok: false, title: `${chosen.name} is too big`, output: `A package can have up to ${formatBytes(MAX_BYTES)}.` });
      return;
    }
    setProgress(0);
    try {
      await uploadFile(PACKAGE_PATH, chosen, setProgress);
      setProgress(1);
      const r = await call('milkflint.packages', 'install_file', {}, replySchema);
      const name = r.name ?? chosen.name;
      onDone({
        ok: r.ok,
        title: !r.ok
          ? tr('{0} was not installed', name)
          : r.copy === true
            ? tr('Installed {0}. It comes back after an upgrade', name)
            : tr('Installed {0}. The router could not keep a copy, so it does not come back after an upgrade', name),
        output: r.output,
      });
    } catch (e) {
      onDone({ ok: false, title: tr('{0} was not installed', chosen.name), output: errorMessage(e) });
    } finally {
      setProgress(undefined);
    }
  }

  return (
    <Card>
      <CardHeading
        title={tr('Install from a file')}
        description={tr(
          'An .apk file for OpenWrt that you downloaded. The router keeps a copy and installs it again after an upgrade.',
        )}
        action={
          <Button
            variant="outline"
            disabled={busy || progress !== undefined}
            onClick={() => {
              input.current?.click();
            }}
          >
            {progress === undefined ? <FileUpIcon /> : <LoaderCircleIcon className="animate-spin" />}
            {tr('Choose a file')}
          </Button>
        }
      />
      <input
        ref={input}
        type="file"
        accept=".apk"
        className="sr-only"
        tabIndex={-1}
        aria-label={tr('Package file')}
        onChange={(e) => {
          setFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {progress !== undefined && (
        <CardContent className="flex flex-col gap-2">
          <Progress value={progress * 100} aria-label={tr('Upload progress')} />
          <p className="text-sm text-muted-foreground">
            {progress < 1 ? tr('Sending the file to the router…') : tr('Installing. This can take a few minutes…')}
          </p>
        </CardContent>
      )}
      <Dialog
        open={file !== undefined}
        onOpenChange={(open) => {
          if (!open) setFile(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {tr('Install')} {file?.name}?
            </DialogTitle>
            <DialogDescription>
              {tr(
                'A package gets full control of the router, and nobody has checked this file. Install it only if you trust its source.',
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setFile(undefined);
              }}
            >
              {tr('Cancel')}
            </Button>
            <Button
              onClick={() => {
                if (file !== undefined) void install(file);
              }}
            >
              {tr('Install')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
