import { tr } from '@/lib/i18n';
import { FlaskConicalIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'test-bench',
  get title(): string {
    return tr('Test Bench');
  },
  get description(): string {
    return tr('Test the network from several devices at once, while the router records what it does.');
  },
  icon: FlaskConicalIcon,
  group: 'speed',
  order: 30,
  page: lazyPage(
    () => import('./page'),
    (m) => m.TestBenchPage,
  ),
} satisfies Feature;
