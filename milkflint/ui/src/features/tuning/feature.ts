import { tr } from '@/lib/i18n';
import { SlidersHorizontalIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'tuning',
  get title(): string {
    return tr('Performance Tuning');
  },
  get description(): string {
    return tr('Flow offloading, packet steering, and the CPU speed policy.');
  },
  icon: SlidersHorizontalIcon,
  group: 'advanced',
  order: 10,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.TuningPage,
  ),
} satisfies Feature;
