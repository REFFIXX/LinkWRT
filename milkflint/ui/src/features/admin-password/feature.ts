import { tr } from '@/lib/i18n';
import { KeyRoundIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'admin-password',
  get title(): string {
    return tr('Router Access');
  },
  get description(): string {
    return tr('The admin password, HTTPS, Dropbear SSH settings, and authorized keys.');
  },
  icon: KeyRoundIcon,
  group: 'system',
  order: 16,
  page: lazyPage(
    () => import('./page'),
    (m) => m.RouterAccessPage,
  ),
} satisfies Feature;
