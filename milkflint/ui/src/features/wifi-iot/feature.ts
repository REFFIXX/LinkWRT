import { tr } from '@/lib/i18n';
import { CpuIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-iot',
  get title(): string {
    return tr('IoT Wi-Fi');
  },
  get description(): string {
    return tr('Isolated networks for smart-home plugs, bulbs, cameras, and hubs.');
  },
  icon: CpuIcon,
  group: 'wifi',
  order: 25,
  routerOnly: true,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.IotWifiPage,
  ),
} satisfies Feature;
