import { tr } from '@/lib/i18n';
import { MonitorSmartphoneIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'clients',
  get title(): string {
    return tr('All Devices');
  },
  get description(): string {
    return tr('Rename devices, assign static leases, or block access.');
  },
  icon: MonitorSmartphoneIcon,
  group: 'devices',
  order: 10,
  page: lazyPage(
    () => import('./page'),
    (m) => m.ClientsPage,
  ),
} satisfies Feature;
