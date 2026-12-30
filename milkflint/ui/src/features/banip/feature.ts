import { ShieldXIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'banip',
  title: 'banIP',
  description: 'Manage IP blocklists, country restrictions and exceptions.',
  icon: ShieldXIcon,
  group: 'security',
  order: 50,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.BanipPage,
  ),
} satisfies Feature;
