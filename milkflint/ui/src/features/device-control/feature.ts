import { tr } from '@/lib/i18n';
import { ShieldUserIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'device-control',
  get title(): string {
    return tr('Device Control');
  },
  get description(): string {
    return tr('When each person’s devices may use the internet, with bedtimes, school hours, a daily minute budget, and pauses.');
  },
  icon: ShieldUserIcon,
  group: 'devices',
  order: 15,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.DeviceControlPage,
  ),
} satisfies Feature;
