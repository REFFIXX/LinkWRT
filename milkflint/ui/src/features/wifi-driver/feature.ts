import { tr } from '@/lib/i18n';
import { CpuIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-driver',
  get title(): string {
    return tr('Wi-Fi Driver');
  },
  get description(): string {
    return tr('How the Wi-Fi driver shares the air between devices: airtime, wake times, spatial reuse and more.');
  },
  icon: CpuIcon,
  group: 'advanced',
  order: 20,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.WifiDriverPage,
  ),
} satisfies Feature;
