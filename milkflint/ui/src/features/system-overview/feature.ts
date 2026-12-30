import { RouterIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'system-overview',
  title: 'About This Router',
  description: 'View hardware details, firmware and resource usage.',
  icon: RouterIcon,
  group: 'system',
  order: 10,
  page: lazyPage(
    () => import('./page'),
    (m) => m.SystemOverviewPage,
  ),
} satisfies Feature;
