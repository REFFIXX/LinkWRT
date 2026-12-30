import { createElement, Fragment, type ReactNode } from 'react';
import type German from './de.json';

export type Language = 'en' | 'de';

export function resolveLanguage(preferences: readonly string[], saved?: string | null): Language {
  if (saved === 'de' || saved === 'en') return saved;
  for (const tag of preferences) {
    const primary = tag.split('-')[0]?.toLowerCase();
    if (primary === 'de' || primary === 'en') return primary;
  }
  return 'en';
}

export let language: Language = 'en';
export let locale: 'de-DE' | 'en-US' = 'en-US';
let german: typeof German | undefined;

// Do not delay an English sign-in to download another language.
export async function setMessageLanguage(next: Language): Promise<void> {
  if (next === 'de' && german === undefined) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const loaded = await Promise.race([
        import('./german'),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('Language file timed out'));
          }, 8000);
        }),
      ]);
      german = loaded.default;
    } finally {
      clearTimeout(timer);
    }
  }
  language = next;
  locale = next === 'de' ? 'de-DE' : 'en-US';
}

// Only source messages are keys. Never look up or parse interpolated values
// (host names, user input, router responses, etc.) as messages.
export type Message = keyof typeof German;

export function tr(message: Message, ...values: (string | number)[]): string {
  const pattern = language === 'de' ? (german?.[message] ?? message) : message;
  return values.length === 0 ? pattern : pattern.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)]));
}

// Inline links and other elements can move with the surrounding sentence.
export function trNodes(message: Message, ...values: ReactNode[]): ReactNode[] {
  const pattern = language === 'de' ? (german?.[message] ?? message) : message;
  return pattern
    .split(/\{(\d+)\}/)
    .map((part, i) => (i % 2 === 0 ? part : createElement(Fragment, { key: i }, values[Number(part)])));
}
