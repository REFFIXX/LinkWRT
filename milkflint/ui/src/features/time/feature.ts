import { ClockIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'time',
  title: 'Name & Time',
  description: 'Set the router’s hostname, time zone and clock.',
  icon: ClockIcon,
  group: 'system',
  order: 12,
  page: lazyPage(
    () => import('./page'),
    (m) => m.TimePage,
  ),
} satisfies Feature;
