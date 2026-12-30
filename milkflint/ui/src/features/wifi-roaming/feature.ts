import { RouteIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-roaming',
  title: 'Wi-Fi Roaming',
  description: 'Help devices switch access points using 802.11r, 802.11k and 802.11v.',
  icon: RouteIcon,
  group: 'wifi',
  order: 25,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.WifiRoamingPage,
  ),
} satisfies Feature;
