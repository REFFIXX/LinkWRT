import { tr } from '@/lib/i18n';
import { Globe2Icon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'ipv6',
  title: 'IPv6',
  get description(): string {
    return tr('IPv6 from your provider, and how devices get their addresses.');
  },
  icon: Globe2Icon,
  group: 'network',
  order: 20,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.Ipv6Page,
  ),
} satisfies Feature;
