import { PackageIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'packages',
  title: 'Software & Packages',
  description: 'Find, install and remove optional packages. Core packages remain locked.',
  icon: PackageIcon,
  group: 'advanced',
  order: 25,
  page: lazyPage(
    () => import('./page'),
    (m) => m.PackagesPage,
  ),
} satisfies Feature;
