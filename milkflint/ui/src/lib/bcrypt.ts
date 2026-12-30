import { tr } from '@/lib/i18n';
// bcrypt in the browser, with the library that Burrow VPN's sign-in uses too: a password that a
// service on the router keeps as a hash does not have to leave the browser.
import { loadScript } from '@/lib/script';

interface Bcrypt {
  hash: (password: string, rounds: number) => Promise<string>;
}

declare global {
  interface Window {
    bcrypt?: Bcrypt;
  }
}

export async function bcryptHash(password: string): Promise<string> {
  if (window.bcrypt === undefined) await loadScript('vendor/proton-srp/bcrypt.js');
  if (window.bcrypt === undefined)
    throw new Error(tr('The browser could not load what it needs for the password. Reload the page.'));
  return window.bcrypt.hash(password, 10);
}
