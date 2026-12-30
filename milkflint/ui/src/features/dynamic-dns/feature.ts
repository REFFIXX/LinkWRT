import { tr } from '@/lib/i18n';
import { RefreshCwIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'dynamic-dns',
  get title(): string {
    return tr('Dynamic DNS');
  },
  get description(): string {
    return tr('Keep a hostname pointed at your changing home internet address.');
  },
  icon: RefreshCwIcon,
  group: 'security',
  order: 32,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.DynamicDnsPage,
  ),
} satisfies Feature;
