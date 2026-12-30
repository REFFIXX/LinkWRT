import { CloudIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'cloudflared',
  title: 'Cloudflare Tunnel',
  description: 'Connect to local services through Cloudflare without opening an inbound port.',
  icon: CloudIcon,
  group: 'vpn',
  order: 50,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.CloudflaredPage,
  ),
} satisfies Feature;
