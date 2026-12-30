import { tr } from '@/lib/i18n';
import { GaugeIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'sqm',
  title: 'Smart Queue',
  get description(): string {
    return tr('Keep latency low when the line is busy (SQM with CAKE).');
  },
  icon: GaugeIcon,
  group: 'speed',
  order: 10,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.SqmPage,
  ),
} satisfies Feature;
