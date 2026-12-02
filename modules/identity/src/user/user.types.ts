export type UserStatus = 'active' | 'deleted';

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  status: UserStatus;
  /** Epoch milliseconds of the last successful sign-in. */
  lastLoginAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface UserSession {
  id: string;
  userId: string;
  /** SHA-256 hex of the refresh token; the token itself is never stored. */
  tokenHash: string;
  /** Epoch milliseconds: the idle deadline. */
  expiresAt: number;
  revokedAt: number | null;
  userAgent: string | null;
  createdAt: number;
  updatedAt: number;
}

/** What the API shows of a user: never the password hash. */
export interface PublicUser {
  id: string;
  email: string;
  name: string;
}

/** The answer of a sign-in or a refresh. The refresh token goes in the cookie, never the body. */
export interface SessionGrant {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  user: PublicUser;
}

export interface UserStore {
  findByEmail(email: string): User | null;
  findById(id: string): User | null;
  insert(user: User): void;
  updatePasswordHash(id: string, passwordHash: string, now: number): void;
  updateLastLogin(id: string, now: number): void;
}

export interface SessionStore {
  insert(session: UserSession): void;
  findByTokenHash(tokenHash: string): UserSession | null;
  /** Replaces the hash and the deadline only while the row still holds `oldHash`. */
  rotate(id: string, oldHash: string, newHash: string, expiresAt: number, now: number): boolean;
  revoke(id: string, now: number): void;
  /** Revokes every active session of the user except `keepId`. */
  revokeOthers(userId: string, keepId: string | null, now: number): void;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(passwordHash: string, password: string): Promise<boolean>;
}

export interface AccessTokenSigner {
  sign(userId: string): Promise<string>;
}

export interface Clock {
  now(): number;
}

/** Business records go through the logger `apps/api` passes in (pino in production). */
export interface IdentityLogger {
  info(record: Record<string, unknown>, message: string): void;
}

export const silentLogger: IdentityLogger = { info: () => undefined };
