import { tr } from '@/lib/i18n';
/** Loads a library of the router's own web pages that is not a module. */
export function loadScript(path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(`${import.meta.env.BASE_URL}${path}`, window.location.origin).href;
    script.onload = () => {
      resolve();
    };
    script.onerror = () => {
      script.remove();
      reject(new Error(tr('The browser could not load a part of the page. Reload it.')));
    };
    document.head.append(script);
  });
}
