// What the Tailscale page shows from the router's status. The login link is
// only opened when it is an https URL, so a stray line from the daemon
// cannot become the address of the button.
export const tailscaleStates = ['off', 'starting', 'login', 'approval', 'connected', 'stopped'] as const;
export type TailscaleState = (typeof tailscaleStates)[number];

export function phaseText(state: TailscaleState): string {
  switch (state) {
    case 'off':
      return 'Off';
    case 'starting':
      return 'Starting';
    case 'login':
      return 'Waiting for sign-in';
    case 'approval':
      return 'Waiting for approval';
    case 'connected':
      return 'Connected';
    case 'stopped':
      return 'Stopped';
  }
}

/** Tailscale can also use a self-hosted control server. */
export function authUrl(raw: string): string | undefined {
  if (!/^https:\/\/[^/@\\\s?#]+(?:[/?#][^\s\\]*)?$/.test(raw)) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}
