import { tr } from '@/lib/i18n';
import { CircleSlashIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import type { Feature } from '@/features/types';

function reason({ needs }: Feature): string {
  if (needs?.wifi === true) return tr('It has no Wi-Fi radio. This page appears in the menu if you add one.');
  if (needs?.display === true) return tr('It has no display.');
  return tr('It needs the package {0}, which is not on this router.', needs?.package ?? '');
}

/** In place of a page for hardware this router does not have (an old link or bookmark). */
export function NotOnThisRouter({ feature }: { feature: Feature }): ReactElement {
  return (
    <>
      <PageHeader title={feature.title} description={feature.description} />
      <Alert variant="info">
        <CircleSlashIcon />
        <AlertTitle>{tr('Not for this router')}</AlertTitle>
        <AlertDescription>{reason(feature)}</AlertDescription>
      </Alert>
    </>
  );
}
