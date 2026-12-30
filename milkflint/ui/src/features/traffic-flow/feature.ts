import { GlobeIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'traffic-flow',
  title: 'Live Traffic',
  description: 'See active connections by country, device and port, along with traffic the firewall blocked.',
  icon: GlobeIcon,
  group: 'speed',
  order: 15,
  page: lazyPage(
    () => import('./page'),
    (m) => m.TrafficFlowPage,
  ),
} satisfies Feature;
