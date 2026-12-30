import { CalendarDaysIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'weekly-report',
  title: 'Weekly Report',
  description: 'Weekly data usage, outages, blocked connections and Wi-Fi signal quality.',
  icon: CalendarDaysIcon,
  group: 'devices',
  order: 40,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.WeeklyReportPage,
  ),
} satisfies Feature;
