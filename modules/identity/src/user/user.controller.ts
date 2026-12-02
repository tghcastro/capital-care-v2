/**
 * `/auth` routes: sign-in, refresh, sign-out and password change (plan Surface).
 * The refresh token travels only in the `cc_refresh` cookie (plan door 6).
 */

import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { IdentityError, UnauthorizedError, ValidationError } from '../shared/errors.js';
import { AUTHENTICATION_REQUIRED, type UserService } from './user.service.js';
import type { SessionGrant } from './user.types.js';

export const REFRESH_COOKIE = 'cc_refresh';
const COOKIE_PATH = '/auth';

const signInSchema = z.object({
  email: z
    .string({ error: 'Email is required' })
    .trim()
    .min(1, 'Email is required')
    .pipe(z.email('Email is not valid')),
  password: z.string({ error: 'Password is required' }).min(1, 'Password is required'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string({ error: 'Current password is required' }),
  newPassword: z.string({ error: 'New password is required' }),
});

export interface AuthRouterOptions {
  sessionIdleTtlSeconds: number;
  cookieSecure: boolean;
  /** Resolves the user id of the request's bearer token, or `null`. */
  verifyAccessToken: (token: string | undefined) => Promise<string | null>;
}

/** The value of one cookie from the `Cookie` header; no cookie parser needed for one name. */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      const value = part.slice(eq + 1).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

export function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return undefined;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1];
}

export function createUserRouter(service: UserService, options: AuthRouterOptions): Router {
  const router = Router();

  const cookieAttributes = (maxAge: number): string =>
    [`Path=${COOKIE_PATH}`, 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`]
      .concat(options.cookieSecure ? ['Secure'] : [])
      .join('; ');

  const setRefreshCookie = (res: Response, token: string): void => {
    res.append('Set-Cookie', `${REFRESH_COOKIE}=${token}; ${cookieAttributes(options.sessionIdleTtlSeconds)}`);
  };
  const clearRefreshCookie = (res: Response): void => {
    res.append('Set-Cookie', `${REFRESH_COOKIE}=; ${cookieAttributes(0)}`);
  };

  const sendGrant = (res: Response, grant: SessionGrant): void => {
    setRefreshCookie(res, grant.refreshToken);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ accessToken: grant.accessToken, expiresIn: grant.expiresIn, user: grant.user });
  };

  router.post('/sign-in', async (req: Request, res: Response, next: NextFunction) => {
    const parsed = signInSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return next(new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid input'));
    }
    try {
      const userAgent = req.headers['user-agent'];
      sendGrant(res, await service.signIn({ ...parsed.data, userAgent }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
    try {
      sendGrant(res, await service.refresh(readCookie(req, REFRESH_COOKIE)));
    } catch (err) {
      if (err instanceof UnauthorizedError) clearRefreshCookie(res);
      next(err);
    }
  });

  router.post('/sign-out', (req: Request, res: Response) => {
    service.signOut(readCookie(req, REFRESH_COOKIE));
    clearRefreshCookie(res);
    res.status(204).send();
  });

  router.post('/password', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = await options.verifyAccessToken(bearerToken(req));
      if (!userId) throw new UnauthorizedError(AUTHENTICATION_REQUIRED);
      const parsed = changePasswordSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid input');
      await service.changePassword({ userId, refreshToken: readCookie(req, REFRESH_COOKIE), ...parsed.data });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // Identity errors answer their status and message, like the ledger's controllers.
  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof IdentityError) {
      res.status(err.statusCode).json({ type: err.type, detail: err.message });
      return;
    }
    next(err);
  });

  return router;
}
