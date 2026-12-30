import { tr } from '@/lib/i18n';
import { RouterIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'mode',
  get title(): string {
    return tr('Operating Mode');
  },
  get description(): string {
    return tr("LinkWRT as your main router, or as an access point on another router's network.");
  },
  icon: RouterIcon,
  group: 'advanced',
  order: 15,
  page: lazyPage(
    () => import('./page'),
    (m) => m.ModePage,
  ),
} satisfies Feature;
