import { ChartColumnIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'data-statistics',
  title: 'Data Usage',
  description: 'Compare upload and download totals by device and application.',
  icon: ChartColumnIcon,
  group: 'devices',
  order: 20,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.DataStatisticsPage,
  ),
} satisfies Feature;
