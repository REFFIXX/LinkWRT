import { Share2Icon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'tailscale',
  title: 'Tailscale',
  description: 'Connect this router to your private Tailscale network.',
  icon: Share2Icon,
  group: 'vpn',
  order: 40,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.TailscalePage,
  ),
} satisfies Feature;
