import { tr } from '@/lib/i18n';
import { RadarIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-scan',
  get title(): string {
    return tr('Nearby Networks');
  },
  get description(): string {
    return tr('The Wi-Fi around the router: who’s on your channels and which are quietest, and a radar scan of 5 GHz.');
  },
  icon: RadarIcon,
  group: 'wifi',
  order: 40,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.NearbyPage,
  ),
} satisfies Feature;
