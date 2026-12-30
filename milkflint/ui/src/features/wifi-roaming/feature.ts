import { tr } from '@/lib/i18n';
import { RouteIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-roaming',
  get title(): string {
    return tr('Wi-Fi Roaming');
  },
  get description(): string {
    return tr('Fast handoff (802.11r/k/v) between this router and your access points.');
  },
  icon: RouteIcon,
  group: 'wifi',
  order: 25,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.WifiRoamingPage,
  ),
} satisfies Feature;
