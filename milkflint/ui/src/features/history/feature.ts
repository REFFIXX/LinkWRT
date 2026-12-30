import { tr } from '@/lib/i18n';
import { HistoryIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'history',
  get title(): string {
    return tr('History');
  },
  get description(): string {
    return tr('Every change of your settings, and the way back.');
  },
  icon: HistoryIcon,
  group: 'system',
  order: 29,
  page: lazyPage(
    () => import('./page'),
    (m) => m.HistoryPage,
  ),
} satisfies Feature;
