import { tr } from '@/lib/i18n';
import { UsersIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'wifi-guest',
  get title(): string {
    return tr('Guest Wi-Fi');
  },
  get description(): string {
    return tr('Isolated networks for visitors.');
  },
  icon: UsersIcon,
  group: 'wifi',
  order: 20,
  routerOnly: true,
  needs: { wifi: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.GuestWifiPage,
  ),
} satisfies Feature;
