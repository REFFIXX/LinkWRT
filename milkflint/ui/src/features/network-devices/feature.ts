import { tr } from '@/lib/i18n';
import { EthernetPortIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'network-devices',
  get title(): string {
    return tr('Interfaces & Devices');
  },
  get description(): string {
    return tr('Interfaces, physical and virtual devices, MAC addresses, MTU, VLANs, and bridges.');
  },
  icon: EthernetPortIcon,
  group: 'advanced',
  order: 18,
  page: lazyPage(
    () => import('./page'),
    (m) => m.NetworkDevicesPage,
  ),
} satisfies Feature;
