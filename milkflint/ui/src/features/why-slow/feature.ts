import { TurtleIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'why-slow',
  title: 'Performance Diagnostics',
  description: 'Check for slow internet, weak Wi-Fi, network congestion, DNS delays and high CPU usage.',
  icon: TurtleIcon,
  group: 'speed',
  order: 5,
  page: lazyPage(
    () => import('./page'),
    (m) => m.WhySlowPage,
  ),
} satisfies Feature;
