/**
 * Identity module configuration
 *
 * Read once when the app starts: a bad value stops the app with a message naming the variable.
 */

export interface IdentityConfig {
  dbPath: string;
  /** HS256 secret for access tokens; at least 32 characters. */
  jwtSecret: string;
  /** Access token lifetime, in seconds. */
  accessTokenTtlSeconds: number;
  /** Sliding idle lifetime of a session, in seconds. */
  sessionIdleTtlSeconds: number;
  /** Whether the refresh cookie carries `Secure`. */
  cookieSecure: boolean;
}

type Env = Record<string, string | undefined>;

export const MIN_JWT_SECRET_LENGTH = 32;
const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 900;
const DEFAULT_SESSION_IDLE_TTL_SECONDS = 604_800;

function parseSeconds(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  const value = Number(trimmed);
  if (!/^[0-9]+$/.test(trimmed) || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a whole number of at least 1, got "${raw}"`);
  }
  return value;
}

export function getIdentityConfig(env: Env = process.env): IdentityConfig {
  const jwtSecret = env.AUTH_JWT_SECRET;
  if (jwtSecret === undefined || jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`AUTH_JWT_SECRET must be set to at least ${MIN_JWT_SECRET_LENGTH} characters`);
  }
  return {
    dbPath: env.DB_PATH || './data/capital-care.db',
    jwtSecret,
    accessTokenTtlSeconds: parseSeconds(
      'AUTH_ACCESS_TOKEN_TTL_SECONDS',
      env.AUTH_ACCESS_TOKEN_TTL_SECONDS,
      DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
    ),
    sessionIdleTtlSeconds: parseSeconds(
      'AUTH_SESSION_IDLE_TTL_SECONDS',
      env.AUTH_SESSION_IDLE_TTL_SECONDS,
      DEFAULT_SESSION_IDLE_TTL_SECONDS,
    ),
    cookieSecure: env.AUTH_COOKIE_SECURE?.trim().toLowerCase() !== 'false',
  };
}
