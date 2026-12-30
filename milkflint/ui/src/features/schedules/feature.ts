import { CalendarClockIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'schedules',
  title: 'Scheduled Tasks',
  description: 'Schedule restarts, Wi-Fi changes, display settings or custom commands.',
  icon: CalendarClockIcon,
  group: 'advanced',
  order: 28,
  page: lazyPage(
    () => import('./page'),
    (m) => m.SchedulesPage,
  ),
} satisfies Feature;
