import { tr } from '@/lib/i18n';
import { SmartphoneIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'remote-access',
  title: 'WireGuard',
  get description(): string {
    return tr('A WireGuard server for phones and laptops. This is not an OpenVPN server.');
  },
  icon: SmartphoneIcon,
  group: 'vpn',
  order: 10,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.RemoteAccessPage,
  ),
} satisfies Feature;
