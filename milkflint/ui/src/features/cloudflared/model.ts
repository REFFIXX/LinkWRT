import { tr } from '@/lib/i18n';
// What the Cloudflare Tunnel page makes of the text a person pastes, and of
// the lines cloudflared writes when it cannot connect.
import { z } from 'zod';

export const tunnelStates = ['off', 'starting', 'connected', 'failing', 'stopped'] as const;
export type TunnelState = (typeof tunnelStates)[number];

export function phaseText(state: TunnelState): string {
  switch (state) {
    case 'off':
      return 'Off';
    case 'starting':
      return tr('Connecting');
    case 'connected':
      return tr('Connected');
    case 'failing':
      return tr('Cannot connect');
    case 'stopped':
      return tr('Not running');
  }
}

/**
 * The token in the pasted text. Cloudflare's dashboard shows a whole command
 * with the token at its end, so that is accepted too. Undefined when the text
 * holds no token. The router checks what is inside it.
 */
export function tokenIn(pasted: string): string | undefined {
  // a token is base64 of a JSON object, and {" is always eyJ
  return /(?:^|[\s='"])(eyJ[A-Za-z0-9+/]{20,}={0,2})(?=$|[\s'"])/.exec(pasted)?.[1];
}

/** `Message error="reason" connIndex=0` as "Message: reason". */
export function errorText(line: string): string {
  const reason = /\serror="((?:[^"\\]|\\.)*)"/.exec(line)?.[1]?.replace(/\\(.)/g, '$1');
  const message = line.replace(/(?:\s[A-Za-z]\w*=(?:"(?:[^"\\]|\\.)*"|\S*))+$/, '').trim();
  return reason === undefined || reason === '' ? message : `${message}: ${reason}`;
}

/** What to do about an error, for the two causes a person can fix here. */
export function errorAdvice(line: string): string | undefined {
  if (/failed to get tunnel|unauthorized|invalid tunnel secret|tunnel not found/i.test(line))
    return tr(
      'Cloudflare does not accept this token. The tunnel was deleted, or its token was replaced. Copy the token again from the Cloudflare dashboard.',
    );
  if (/lookup .*argotunnel\.com|network is unreachable|no such host/i.test(line))
    return tr('The router could not find Cloudflare. Check that its internet connection and its DNS work.');
  return undefined;
}

/** Sign-in with Cloudflare Access, as the router tells it. */
export const accessSchema = z.object({
  enabled: z.boolean(),
  team: z.string(),
  aud: z.string(),
  emails: z.array(z.string()),
  has_keys: z.boolean(),
  last_time: z.number(),
  last_email: z.string(),
});
export type Access = z.output<typeof accessSchema>;

/** `https://Team.cloudflareaccess.com/` or just `team` as the domain the router saves. The router checks it. */
export function teamDomain(typed: string): string {
  const host = typed
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  return host === '' || host.includes('.') ? host : `${host}.cloudflareaccess.com`;
}

/** The addresses in a list with commas, semicolons, spaces, or lines between them. */
export function emailsIn(typed: string): string[] {
  return [
    ...new Set(
      typed
        .toLowerCase()
        .split(/[\s,;]+/)
        .filter((email) => email !== ''),
    ),
  ];
}

export const refusals = [
  '',
  'missing',
  'no_token',
  'bad_token',
  'write',
  'incomplete',
  'bad_team',
  'bad_aud',
  'bad_email',
  'no_keys',
] as const;
export type Refusal = (typeof refusals)[number];

export function refusalText(refused: Exclude<Refusal, ''>): string {
  switch (refused) {
    case 'missing':
      return tr('Install cloudflared first.');
    case 'no_token':
      return tr('Save a tunnel token first.');
    case 'bad_token':
      return tr('That is not a tunnel token. Copy it again from the Cloudflare dashboard.');
    case 'write':
      return tr('The router could not save the change. Its storage may be full.');
    case 'incomplete':
      return tr('Fill in and save the settings first.');
    case 'bad_team':
      return tr('That is not a team domain. It looks like your-team.cloudflareaccess.com.');
    case 'bad_aud':
      return tr('That is not an AUD tag. It has 64 characters, 0 to 9 and a to f.');
    case 'bad_email':
      return tr('Enter one to 32 email addresses, separated by commas.');
    case 'no_keys':
      return tr(
        'Cloudflare has no keys for this team. Check the team domain and the router’s internet connection. Nothing was saved.',
      );
  }
}
