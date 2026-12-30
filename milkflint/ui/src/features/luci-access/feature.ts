import { tr } from '@/lib/i18n';
import { AppWindowIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'luci-access',
  get title(): string {
    return tr('LuCI Access');
  },
  get description(): string {
    return tr('Open LuCI and third-party LuCI apps.');
  },
  icon: AppWindowIcon,
  group: 'advanced',
  order: 30,
  page: lazyPage(
    () => import('./page'),
    (m) => m.LuciAccessPage,
  ),
} satisfies Feature;
