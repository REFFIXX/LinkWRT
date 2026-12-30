import { tr } from '@/lib/i18n';
import { RadarIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'network-quality',
  get title(): string {
    return tr('Network Quality');
  },
  get description(): string {
    return tr('Latency to your gateway, the internet and DNS, measured continuously.');
  },
  icon: RadarIcon,
  group: 'speed',
  order: 20,
  page: lazyPage(
    () => import('./page'),
    (m) => m.NetworkQualityPage,
  ),
} satisfies Feature;
