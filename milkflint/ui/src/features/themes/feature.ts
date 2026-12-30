import { tr } from '@/lib/i18n';
import { PaletteIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'themes',
  get title(): string {
    return tr('Themes');
  },
  get description(): string {
    return tr('Pick how the interface looks, or change a theme’s colors and keep your own.');
  },
  icon: PaletteIcon,
  group: 'system',
  order: 70,
  page: lazyPage(
    () => import('./page'),
    (m) => m.ThemesPage,
  ),
} satisfies Feature;
