/**
 * `requireUser`: every data route needs a valid access token.
 *
 * Verifies the `Authorization: Bearer` token and hands its user id to the ledger's controllers in
 * `res.locals.userId`; anything else answers `401` (docs/tech/definitions/security.md). The only
 * place in the API that reads who the caller is.
 */

import type { RequestHandler } from 'express';

const AUTHENTICATION_REQUIRED = { type: 'UnauthorizedError', detail: 'Authentication required' };

export function requireUser(
  verifyAccessToken: (token: string | undefined) => Promise<string | null>,
): RequestHandler {
  return async (req, res, next) => {
    const header = req.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
    const userId = await verifyAccessToken(match?.[1]);
    if (!userId) {
      res.status(401).json(AUTHENTICATION_REQUIRED);
      return;
    }
    res.locals.userId = userId;
    next();
  };
}
