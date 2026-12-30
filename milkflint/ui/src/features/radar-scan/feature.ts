import { SatelliteDishIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'radar-scan',
  title: 'Radar Scan',
  description: 'Scan 5 GHz channels for radar and review detections.',
  icon: SatelliteDishIcon,
  group: 'wifi',
  order: 40,
  // a tab of Nearby networks (#/wifi-scan/radar); this address opens it
  inMenu: false,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.RadarScanPage,
  ),
} satisfies Feature;
