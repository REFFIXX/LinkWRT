import { tr } from '@/lib/i18n';
import { TriangleAlertIcon } from 'lucide-react';
import { type ReactElement, useEffect } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { announce } from '@/lib/announce';
import { errorMessage } from '@/lib/utils';

export function LoadError({ error, retry }: { error: unknown; retry: () => void }): ReactElement {
  const text = errorMessage(error);
  // after the name of the page, which is read out as it opens
  useEffect(() => {
    const later = setTimeout(() => {
      announce(`Couldn’t load the settings. ${text}`);
    }, 1000);
    return () => {
      clearTimeout(later);
    };
  }, [text]);
  return (
    <Alert variant="destructive">
      <TriangleAlertIcon />
      <AlertTitle>{tr("Couldn't load the settings")}</AlertTitle>
      <AlertDescription>
        {text}
        <Button variant="outline" size="sm" onClick={retry} className="mt-2">
          {tr('Try again')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function FormSkeleton(): ReactElement {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-64 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
