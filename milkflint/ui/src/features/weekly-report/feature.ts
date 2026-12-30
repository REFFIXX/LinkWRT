import { tr } from '@/lib/i18n';
import { CalendarDaysIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'weekly-report',
  get title(): string {
    return tr('Weekly Report');
  },
  get description(): string {
    return tr('Data used, outages, blocked threats and Wi-Fi health, week by week.');
  },
  icon: CalendarDaysIcon,
  group: 'devices',
  order: 40,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.WeeklyReportPage,
  ),
} satisfies Feature;
