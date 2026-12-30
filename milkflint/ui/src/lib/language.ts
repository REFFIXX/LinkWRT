import { type Language, resolveLanguage, setMessageLanguage } from './i18n';

const storageKey = 'milkflint.language';

export async function initializeLanguage(): Promise<void> {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {
    // Storage may be disabled.
  }
  const { languages, language } = navigator;
  try {
    await applyLanguage(resolveLanguage(languages.length > 0 ? languages : [language], saved));
  } catch {
    // A missing translation chunk after an upgrade must not block sign-in.
    await applyLanguage('en');
  }
}

async function applyLanguage(next: Language): Promise<void> {
  await setMessageLanguage(next);
  document.documentElement.lang = next;
}

// Only an explicit choice overrides the browser's preference list.
export async function setLanguage(next: Language): Promise<void> {
  await applyLanguage(next);
  try {
    localStorage.setItem(storageKey, next);
  } catch {
    // The selection still applies to this page.
  }
}
