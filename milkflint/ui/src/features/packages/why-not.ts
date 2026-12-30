import { tr } from '@/lib/i18n';
// Why a package did not come back after an upgrade: `file`, `kernel`, or what apk said.
export function whyNot(reason: string): string {
  if (reason === 'file')
    return tr('It was installed from a file. Install it again the same way, and the router keeps a copy for the next upgrade.');
  if (reason === 'kernel') return tr('Kernel modules only work with the firmware they were made for.');
  if (reason.includes('no such package')) return tr('Its package source does not have it anymore.');
  return reason === '' ? tr('It could not be installed.') : reason;
}
