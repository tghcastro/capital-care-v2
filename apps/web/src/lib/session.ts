import { createAuthClient, type PublicUser, type SignedIn } from '@capital-care/shared';
import { useSyncExternalStore } from 'react';

/**
 * The session, in memory only: the access token is never written to localStorage, sessionStorage
 * or a cookie. A page load restores it through `POST /auth/refresh`, which reads the HttpOnly
 * refresh cookie the browser holds.
 */
export type SessionStatus = 'loading' | 'signed-in' | 'signed-out';
export type SessionNotice = 'Session expired' | 'Signed out';

export interface SessionState {
  status: SessionStatus;
  accessToken: string | null;
  user: PublicUser | null;
  /** Shown once on the sign-in page. */
  notice: SessionNotice | null;
}

const INITIAL: SessionState = { status: 'loading', accessToken: null, user: null, notice: null };

let state: SessionState = INITIAL;
let restoring: Promise<string | null> | null = null;
let refreshing: Promise<string | null> | null = null;
const listeners = new Set<() => void>();

export const authClient = createAuthClient({ baseUrl: '' });

function set(next: SessionState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function getSession(): SessionState {
  return state;
}

export function useSession(): SessionState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state
  );
}

export function signedIn(answer: SignedIn): void {
  set({ status: 'signed-in', accessToken: answer.accessToken, user: answer.user, notice: null });
}

export function signedOut(notice: SessionNotice | null = null): void {
  set({ status: 'signed-out', accessToken: null, user: null, notice });
}

/**
 * Renews the access token. One refresh at a time: the refresh cookie rotates, so a second
 * call with the old cookie would end the session.
 */
export function refreshSession(): Promise<string | null> {
  refreshing ??= authClient
    .refresh()
    .catch(() => null)
    .then((answer) => {
      if (answer) signedIn(answer);
      return answer?.accessToken ?? null;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Restores the session once, when the app loads. */
export function restoreSession(): Promise<string | null> {
  restoring ??= refreshSession().then((token) => {
    if (!token) signedOut();
    return token;
  });
  return restoring;
}

/** A request answered `401` even after a refresh. */
export function sessionExpired(): void {
  if (state.status === 'signed-in') signedOut('Session expired');
}

/** Back to the state of a fresh page load. For tests. */
export function resetSession(next: Partial<SessionState> = {}): void {
  restoring = next.status && next.status !== 'loading' ? Promise.resolve(next.accessToken ?? null) : null;
  refreshing = null;
  set({ ...INITIAL, ...next });
}
