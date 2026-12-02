/**
 * Identity module
 *
 * Exports:
 * - Routers: the `/auth` router, mounted by apps/api
 * - Token check: the user id of a bearer token, used by the `requireUser` middleware of apps/api
 * - Lifecycle helpers: schema migration and database shutdown, called by apps/api
 * - Test users: the seed run by apps/api `seed.ts`
 * - Public types
 *
 * The ledger never imports this module; apps/api composes both (plan door 8).
 */

import { getIdentityConfig } from './config.js';
import { closeDatabase, getDatabase } from './shared/persistence/client.js';
import { migrateIdentityDatabase } from './shared/persistence/migrate.js';
import { createUserRouter } from './user/user.controller.js';
import { argon2Hasher } from './user/user.password.js';
import { SessionRepository, UserRepository } from './user/user.repository.js';
import { seedTestUsersWith } from './user/user.seed.js';
import { UserService } from './user/user.service.js';
import { createAccessTokenSigner, verifyAccessTokenWith } from './user/user.token.js';
import { silentLogger, type IdentityLogger } from './user/user.types.js';

export { getIdentityConfig, type IdentityConfig } from './config.js';
export type { IdentityLogger, PublicUser } from './user/user.types.js';
export { AUTHENTICATION_REQUIRED } from './user/user.service.js';

const systemClock = { now: () => Date.now() };

export function createIdentityRouters(options: { logger?: IdentityLogger } = {}) {
  const config = getIdentityConfig();
  const db = getDatabase(config.dbPath);
  const service = new UserService({
    users: new UserRepository(db),
    sessions: new SessionRepository(db),
    hasher: argon2Hasher,
    tokens: createAccessTokenSigner(config.jwtSecret, config.accessTokenTtlSeconds),
    clock: systemClock,
    logger: options.logger ?? silentLogger,
    accessTokenTtlSeconds: config.accessTokenTtlSeconds,
    sessionIdleTtlSeconds: config.sessionIdleTtlSeconds,
  });
  const verify = (token: string | undefined) => verifyAccessTokenWith(token, config.jwtSecret);
  const authRouter = createUserRouter(service, {
    sessionIdleTtlSeconds: config.sessionIdleTtlSeconds,
    cookieSecure: config.cookieSecure,
    verifyAccessToken: verify,
  });
  return { authRouter, verifyAccessToken: verify };
}

/** The user id of a valid access token, or `null` (missing, malformed, forged or expired). */
export function verifyAccessToken(
  token: string | undefined,
  secret: string = getIdentityConfig().jwtSecret,
): Promise<string | null> {
  return verifyAccessTokenWith(token, secret);
}

export function migrateIdentity(dbPath: string = process.env.DB_PATH || './data/capital-care.db'): void {
  migrateIdentityDatabase(dbPath);
}

export function closeIdentityDatabase(): void {
  closeDatabase();
}

/**
 * Creates the five test users with passwords `<TEST_USER_PASSWORD_PREFIX><n>`. Needs no token
 * secret: it signs nobody in. Returns the process exit code.
 */
export async function seedTestUsers(
  options: { env?: Record<string, string | undefined>; print?: (line: string) => void } = {},
): Promise<number> {
  const env = options.env ?? process.env;
  const print = options.print ?? ((line: string) => console.log(line));
  const db = getDatabase(env.DB_PATH || './data/capital-care.db');
  const service = new UserService({
    users: new UserRepository(db),
    sessions: new SessionRepository(db),
    hasher: argon2Hasher,
    tokens: { sign: () => Promise.reject(new Error('the seed signs nobody in')) },
    clock: systemClock,
    logger: silentLogger,
    accessTokenTtlSeconds: 1,
    sessionIdleTtlSeconds: 1,
  });
  return seedTestUsersWith(service, env.TEST_USER_PASSWORD_PREFIX, print);
}
