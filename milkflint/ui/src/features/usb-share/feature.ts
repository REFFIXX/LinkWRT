import { HardDriveIcon } from 'lucide-react';
import { lazyPage } from '../lazy-page';
import type { Feature } from '../types';

export const feature = {
  id: 'usb-share',
  title: 'USB Sharing',
  description: 'Choose USB folders to share with computers, phones and TVs. Sharing starts only after you add a share.',
  icon: HardDriveIcon,
  group: 'system',
  order: 36,
  routerOnly: true,
  page: lazyPage(
    () => import('./page'),
    (m) => m.UsbSharePage,
  ),
} satisfies Feature;
