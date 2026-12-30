import { HistoryIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'history',
  title: 'History',
  description: 'Review configuration changes and restore earlier settings.',
  icon: HistoryIcon,
  group: 'system',
  order: 29,
  page: lazyPage(
    () => import('./page'),
    (m) => m.HistoryPage,
  ),
} satisfies Feature;
