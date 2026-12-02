import { useEffect, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { restoreSession, useSession } from '../lib/session';

/** A redirect target is used only when it is a path on this site; anything else shows `/`. */
export function safeRedirect(target: string | null): string {
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) {
    return '/';
  }
  return target;
}

/** Restores the session once, and renders no page until `/auth/refresh` has answered. */
export function SessionRoot() {
  const { status } = useSession();
  useEffect(() => {
    void restoreSession();
  }, []);
  if (status === 'loading') {
    return (
      <p role="status" className="p-6 text-sm text-body">
        Loading…
      </p>
    );
  }
  return <Outlet />;
}

/** A protected page: a signed-out user is sent to sign-in, which returns them here afterwards. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const location = useLocation();
  if (status !== 'signed-in') {
    const back = `${location.pathname}${location.search}`;
    return <Navigate to={`/sign-in?redirect=${encodeURIComponent(back)}`} replace />;
  }
  return <>{children}</>;
}
