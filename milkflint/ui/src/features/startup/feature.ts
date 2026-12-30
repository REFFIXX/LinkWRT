import { tr } from '@/lib/i18n';
import { PowerIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'startup',
  get title(): string {
    return tr('Startup');
  },
  get description(): string {
    return tr('Which services start at boot, and commands in /etc/rc.local.');
  },
  icon: PowerIcon,
  group: 'advanced',
  order: 29,
  page: lazyPage(
    () => import('./page'),
    (m) => m.StartupPage,
  ),
} satisfies Feature;
