import { RouteIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'vpn-client',
  title: 'WireGuard Client',
  description: 'Route selected devices and networks through a WireGuard or AmneziaWG tunnel.',
  icon: RouteIcon,
  group: 'vpn',
  order: 20,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.VpnClientPage,
  ),
} satisfies Feature;
