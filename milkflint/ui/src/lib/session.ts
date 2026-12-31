// Login state. The router issues a session id (rpcd's ubus session, the same
// kind LuCI uses); it lives in sessionStorage, so it ends with the tab.
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { current } from './router';
import { call, callAnonymous, exec, NULL_SESSION, onSessionExpired, setSessionId } from './ubus';

const STORAGE_KEY = 'milkflint.session';
/** Set by signing out, for this tab: a pass from Cloudflare Access would sign the person in again at once. */
const SIGNED_OUT_KEY = 'milkflint.signed-out';
/** Signs in with Cloudflare Access (features/cloudflared/cgi). With ?luci it opens LuCI, signed in. */
const ACCESS_URL = '/cgi-bin/milkflint-cloudflared';
export const ACCESS_LUCI_URL = `${ACCESS_URL}?luci`;
/** Cloudflare answers this itself, on the tunnel's own host name: it takes the pass away and shows its signed-out page. */
const ACCESS_LOGOUT_URL = '/cdn-cgi/access/logout';

/**
 * The admin password earlier LinkWRT images gave a fresh install. A fresh
 * install now has none, as on OpenWrt; a router upgraded from one of those
 * images with its settings kept may still have this one.
 */
export const OLD_DEFAULT_PASSWORD = 'password';

/** The admin (root) password: none set (anyone can sign in), still the old default, or set. */
export type AdminPassword = 'none' | 'old-default' | 'set';

export type SessionState =
  | { status: 'anonymous'; reason?: 'expired' | 'logged-out' | 'idle' }
  | {
      status: 'authenticated';
      id: string;
      username: string;
      adminPassword: AdminPassword;
      /** Signed in with Cloudflare Access, not with the password. */
      access?: boolean | undefined;
    };

function readStored(): SessionState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      const parsed = z
        .object({
          id: z.string().length(32),
          username: z.string(),
          adminPassword: z.enum(['none', 'old-default', 'set']).default('set'),
          access: z.boolean().optional(),
        })
        .safeParse(JSON.parse(raw));
      if (parsed.success) return { status: 'authenticated', ...parsed.data };
    }
    if (sessionStorage.getItem(SIGNED_OUT_KEY) !== null) return { status: 'anonymous', reason: 'logged-out' };
  } catch {
    // Storage blocked or corrupt: start logged out.
  }
  return { status: 'anonymous' };
}

let state: SessionState = readStored();
if (state.status === 'authenticated') setSessionId(state.id);
const listeners = new Set<() => void>();

/** Pages where work or a measurement goes on while nobody touches them: they get an hour. */
const LONG_WORK = /^(backup-reset|internet|packages|terminal|test-bench|traffic-flow|upgrade|wifi|wifi-driver|wifi-scan)$/;
let used = Date.now();

/** Ten minutes without a person: the tab forgets its session, as if it was closed. */
function checkIdle(): void {
  if (state.status === 'authenticated' && Date.now() - used >= (LONG_WORK.test(current()) ? 60 : 10) * 60_000)
    update({ status: 'anonymous', reason: 'idle' });
}

if (typeof window !== 'undefined') {
  setInterval(checkIdle, 1000);
  for (const event of ['pointerdown', 'pointermove', 'keydown', 'wheel'])
    window.addEventListener(
      event,
      () => {
        checkIdle(); // the first touch after the computer slept comes too late
        used = Date.now();
      },
      { capture: true, passive: true },
    );
}

function update(next: SessionState): void {
  state = next;
  setSessionId(next.status === 'authenticated' ? next.id : NULL_SESSION);
  try {
    if (next.status === 'authenticated') {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ id: next.id, username: next.username, adminPassword: next.adminPassword, access: next.access }),
      );
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
    if (next.status === 'anonymous' && (next.reason === 'logged-out' || next.reason === 'idle'))
      sessionStorage.setItem(SIGNED_OUT_KEY, '1');
    else sessionStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Storage unavailable: the session just won't survive a reload.
  }
  for (const listener of listeners) listener();
}

onSessionExpired(() => {
  if (state.status === 'authenticated') update({ status: 'anonymous', reason: 'expired' });
});

const loginResult = z.object({
  ubus_rpc_session: z.string().length(32),
  data: z.object({ username: z.string() }).partial().optional(),
});

/** Throws UbusError (permission denied) for a wrong username or password. */
export async function login(username: string, password: string): Promise<void> {
  const res = await callAnonymous('session', 'login', { username, password, timeout: 3600 }, loginResult);
  // While the account has no password the router takes any, so ask it.
  // A router without the call: an empty password is the likely sign.
  setSessionId(res.ubus_rpc_session);
  const set = await call('milkflint.adminpassword', 'status', {}, z.object({ set: z.boolean() })).then(
    (r) => r.set,
    () => password !== '',
  );
  update({
    status: 'authenticated',
    id: res.ubus_rpc_session,
    username: res.data?.username ?? username,
    adminPassword: !set ? 'none' : password === OLD_DEFAULT_PASSWORD ? 'old-default' : 'set',
  });
}

const accessErrors = ['off', 'none', 'invalid', 'expired', 'clock', 'keys', 'unlisted', 'busy'] as const;
export type AccessError = (typeof accessErrors)[number];
/** Why Cloudflare Access did not sign the person in. `email` is set for 'unlisted'. */
export interface AccessRefusal {
  error: AccessError;
  email?: string | undefined;
}
const accessReply = z.union([
  z.object({ sid: z.string().length(32) }),
  z.object({ error: z.enum(accessErrors), email: z.string().optional() }),
]);

/** When Cloudflare Access last signed this tab in: a session that ends right after is not asked for again. */
let accessAt = -Infinity;
export function accessJustUsed(): boolean {
  return performance.now() - accessAt < 30_000;
}

/**
 * Signs in with the pass that the browser got from Cloudflare Access, if it has
 * one. Undefined when that worked. No answer counts as 'off': a router without
 * this, or one that is away, and the password's own error then says so.
 */
export async function loginWithAccess(signal?: AbortSignal): Promise<AccessRefusal | undefined> {
  let answer: z.output<typeof accessReply>;
  try {
    const timeout = AbortSignal.timeout(25_000);
    const res = await fetch(ACCESS_URL, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    });
    answer = accessReply.parse(await res.json());
  } catch {
    return { error: 'off' };
  }
  if ('error' in answer) return answer;
  // the person signed in with the password meanwhile
  if (signal?.aborted === true || state.status === 'authenticated') return undefined;
  const { sid } = answer;
  setSessionId(sid);
  const set = await call('milkflint.adminpassword', 'status', {}, z.object({ set: z.boolean() })).then(
    (r) => r.set,
    () => true,
  );
  accessAt = performance.now();
  update({ status: 'authenticated', id: sid, username: 'root', adminPassword: set ? 'set' : 'none', access: true });
  return undefined;
}

/** After the admin password changes. */
export function setAdminPassword(adminPassword: AdminPassword): void {
  if (state.status === 'authenticated') update({ ...state, adminPassword });
}

/** Is Cloudflare between this page and the router? If not, nobody answers ACCESS_LOGOUT_URL. */
async function throughCloudflare(): Promise<boolean> {
  try {
    const res = await fetch(window.location.pathname, {
      method: 'HEAD',
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    });
    // a redirect: the pass has expired, and Access asks for a new one
    return res.type === 'opaqueredirect' || res.headers.has('cf-ray');
  } catch {
    return false;
  }
}

/** Signs out. A session of Cloudflare Access ends at Cloudflare too, or the next visit would be signed in again. */
export async function logout(): Promise<void> {
  // asked first: once the session is gone, a page that notices would sign in again with the pass
  const leave = state.status === 'authenticated' && state.access === true && (await throughCloudflare());
  // Also end any AdGuard Home router-login session: best-effort, and not waited for (the router
  // gives a hung AdGuard Home 2 s); keepalive lets it finish after the page moves on.
  void fetch('/cgi-bin/milkflint-adguardhome', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: '{"logout":true}',
  }).catch(() => undefined);
  try {
    await exec('session', 'destroy');
  } catch {
    // Still sign out locally if the router already dropped the session or connection.
  } finally {
    update({ status: 'anonymous', reason: 'logged-out' });
  }
  if (!leave) return;
  // whoever comes back has signed in at Cloudflare again
  try {
    sessionStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
  window.location.assign(ACCESS_LOGOUT_URL);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, () => state);
}
