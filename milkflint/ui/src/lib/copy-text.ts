/** Copies text. The router's page is plain http, where the clipboard API isn't there. */
export function copyText(text: string): void {
  void tryCopy(text);
}

export async function tryCopy(text: string): Promise<boolean> {
  if (window.isSecureContext && 'clipboard' in navigator) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  const before = document.activeElement;
  const t = document.createElement('textarea');
  t.value = text;
  t.style.position = 'fixed';
  document.body.append(t);
  try {
    t.select();
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- the one way to copy on a plain-http page
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    t.remove();
    if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  }
}
