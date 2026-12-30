import { bool, type Section, str } from '@/lib/api/uci';

export function shapingEnabled(queues: readonly Section[], settings: readonly Section[]): boolean {
  return (
    queues.some((s) => s['.type'] === 'queue' && bool(s, 'enabled')) ||
    settings.some((s) => s['.type'] === 'device_limit' && (Number(str(s, 'up')) > 0 || Number(str(s, 'down')) > 0))
  );
}

interface Flow {
  offload: boolean;
  offloadHw: boolean;
}

export function blocksHardware(saved: Flow, next: Flow, shaping: boolean | undefined): boolean {
  return next.offloadHw && next.offload && !(saved.offloadHw && saved.offload) && shaping !== false;
}
