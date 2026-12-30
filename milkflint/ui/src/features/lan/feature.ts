import { tr } from '@/lib/i18n';
import { NetworkIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'lan',
  title: 'LAN',
  get description(): string {
    return tr("The router's address and DHCP pool, leases, and live connections.");
  },
  icon: NetworkIcon,
  group: 'network',
  order: 8,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.LanPage,
  ),
} satisfies Feature;
