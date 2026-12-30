import { SmartphoneIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'remote-access',
  title: 'WireGuard Server',
  description: 'Connect to your home network remotely using WireGuard or AmneziaWG.',
  icon: SmartphoneIcon,
  group: 'vpn',
  order: 10,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.RemoteAccessPage,
  ),
} satisfies Feature;
