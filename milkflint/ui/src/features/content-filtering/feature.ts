import { tr } from '@/lib/i18n';
import { ShieldCheckIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'content-filtering',
  get title(): string {
    return tr('Content Filtering');
  },
  get description(): string {
    return tr('Block adult sites, malware, gambling, apps and custom domains network-wide or per person.');
  },
  icon: ShieldCheckIcon,
  group: 'security',
  order: 35,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.ContentFilteringPage,
  ),
} satisfies Feature;
