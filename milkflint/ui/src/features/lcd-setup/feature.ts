import { tr } from '@/lib/i18n';
import { MonitorIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'lcd-setup',
  get title(): string {
    return tr('LCD Setup');
  },
  get description(): string {
    return tr('What the front panel shows, and when it sleeps.');
  },
  icon: MonitorIcon,
  group: 'system',
  order: 34,
  needs: { display: true },
  page: lazyPage(
    () => import('./page'),
    (m) => m.LcdSetupPage,
  ),
} satisfies Feature;
