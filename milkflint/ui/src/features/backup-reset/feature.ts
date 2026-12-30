import { tr } from '@/lib/i18n';
import { ArchiveRestoreIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'backup-reset',
  get title(): string {
    return tr('Backup & Reset');
  },
  get description(): string {
    return tr('Save your settings, restart, or go back to factory settings.');
  },
  icon: ArchiveRestoreIcon,
  group: 'system',
  order: 30,
  page: lazyPage(
    () => import('./page'),
    (m) => m.BackupResetPage,
  ),
} satisfies Feature;
