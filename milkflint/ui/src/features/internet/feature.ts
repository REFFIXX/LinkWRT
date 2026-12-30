import { GlobeIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'internet',
  title: 'Internet',
  description: 'Configure the router’s internet connection and review the active link.',
  icon: GlobeIcon,
  order: 5,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.InternetPage,
  ),
} satisfies Feature;
