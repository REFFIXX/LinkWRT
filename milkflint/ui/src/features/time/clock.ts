import { LOCALE } from '@/lib/locale';

/** Ignore up to one second of poll rounding. Follow larger clock corrections in either direction. */
export function displayTime(previous: number | undefined, candidate: number): number {
  if (previous === undefined || previous - candidate > 1000) return candidate;
  return Math.max(previous, candidate);
}

/** Old configs may contain POSIX timezone strings, which Intl does not accept. */
export function supportedTimeZone(candidate: string | undefined): string {
  if (candidate === undefined || candidate === '') return 'UTC';
  try {
    new Intl.DateTimeFormat(LOCALE, { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}
