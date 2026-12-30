import { tr } from '@/lib/i18n';
import { TurtleIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'why-slow',
  get title(): string {
    return tr('Why Is It Slow?');
  },
  get description(): string {
    return tr('One answer: the internet line, the Wi-Fi, a full line, DNS, or the router.');
  },
  icon: TurtleIcon,
  group: 'speed',
  order: 5,
  page: lazyPage(
    () => import('./page'),
    (m) => m.WhySlowPage,
  ),
} satisfies Feature;
