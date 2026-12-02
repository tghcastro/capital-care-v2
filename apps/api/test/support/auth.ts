import { createHmac } from 'node:crypto';

/**
 * Test support: a valid access token for a user id, signed like the identity module signs them
 * (HS256, `iss` capital-care) with the test secret vitest sets in `AUTH_JWT_SECRET`. Lets the
 * ledger's API tests act as a user without signing in.
 */
export function bearerFor(
  userId: string,
  options: { expiresInSeconds?: number; secret?: string; withoutExpiry?: boolean } = {},
): string {
  const secret = options.secret ?? process.env.AUTH_JWT_SECRET ?? '';
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS256' })}.${encode({
    sub: userId,
    iss: 'capital-care',
    iat: now,
    ...(options.withoutExpiry ? {} : { exp: now + (options.expiresInSeconds ?? 900) }),
  })}`;
  const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
  return `Bearer ${unsigned}.${signature}`;
}
