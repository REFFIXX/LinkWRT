import { CircleSlashIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import type { Feature } from '@/features/types';

function reason({ needs }: Feature): string {
  if (needs?.wifi === true) return 'This router has no Wi-Fi radio. The page will appear in the menu if you add one.';
  if (needs?.display === true) return 'This router has no display.';
  return `This page requires the ${needs?.package ?? ''} package.`;
}

/** In place of a page for hardware this router does not have (an old link or bookmark). */
export function NotOnThisRouter({ feature }: { feature: Feature }): ReactElement {
  return (
    <>
      <PageHeader title={feature.title} description={feature.description} />
      <Alert variant="info">
        <CircleSlashIcon />
        <AlertTitle>Page unavailable</AlertTitle>
        <AlertDescription>{reason(feature)}</AlertDescription>
      </Alert>
    </>
  );
}
