import { tr } from '@/lib/i18n';
import { GlobeIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'internet',
  title: 'Internet',
  get description(): string {
    return tr('How the router connects to your provider.');
  },
  icon: GlobeIcon,
  order: 5,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.InternetPage,
  ),
} satisfies Feature;
