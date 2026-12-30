import { tr } from '@/lib/i18n';
import { ScrollTextIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'firewall-log',
  get title(): string {
    return tr('Firewall Log');
  },
  get description(): string {
    return tr('Connections dropped by the firewall.');
  },
  icon: ScrollTextIcon,
  group: 'security',
  order: 12,
  inMenu: false,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.FirewallLogPage,
  ),
} satisfies Feature;
