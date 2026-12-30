import { MonitorIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'lcd-setup',
  title: 'LCD Setup',
  description: 'Choose what the display shows, set its language and schedule sleep times.',
  icon: MonitorIcon,
  group: 'system',
  order: 34,
  needs: { display: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.LcdSetupPage,
  ),
} satisfies Feature;
