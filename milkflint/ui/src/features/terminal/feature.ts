import { SquareTerminalIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'terminal',
  title: 'Terminal',
  description: 'Run commands on the router from your browser.',
  icon: SquareTerminalIcon,
  group: 'advanced',
  order: 31,
  page: lazyPage(
    () => import('./page'),
    (m) => m.TerminalPage,
  ),
} satisfies Feature;
