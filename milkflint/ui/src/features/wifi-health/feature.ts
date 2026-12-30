import { tr } from '@/lib/i18n';
import { HeartPulseIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-health',
  get title(): string {
    return tr('Wi-Fi Health');
  },
  get description(): string {
    return tr('Link quality, weak devices, roaming, steering, mesh, and recent disconnects.');
  },
  icon: HeartPulseIcon,
  group: 'wifi',
  order: 35,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.WifiHealthPage,
  ),
} satisfies Feature;
