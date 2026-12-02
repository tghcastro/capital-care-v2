import type { Response } from 'express';

/**
 * The acting user: the id `apps/api` put in `res.locals.userId` after verifying the caller's
 * access token. The ledger never reads credentials itself. Without one it answers `401`.
 */
export function actingUserId(res: Response): string | null {
  const userId: unknown = res.locals.userId;
  if (typeof userId !== 'string' || userId.length === 0) {
    res.status(401).json({ type: 'UnauthorizedError', detail: 'Authentication required' });
    return null;
  }
  return userId;
}
