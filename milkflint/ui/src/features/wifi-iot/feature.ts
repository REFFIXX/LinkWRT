import { CpuIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-iot',
  title: 'IoT Wi-Fi',
  description: 'Connect smart home devices to a separate Wi-Fi network.',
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
