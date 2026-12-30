import { RouterIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'mode',
  title: 'Operating Mode',
  description: 'Choose router mode to manage your network or access point mode to extend an existing network.',
  icon: RouterIcon,
  group: 'advanced',
  order: 15,
  page: lazyPage(
    () => import('./page'),
    (m) => m.ModePage,
  ),
} satisfies Feature;
