import { WaypointsIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'mesh',
  title: 'Mesh',
  description: 'Connect access points over Ethernet or an 802.11s wireless mesh.',
  icon: WaypointsIcon,
  group: 'wifi',
  order: 30,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.MeshPage,
  ),
} satisfies Feature;
