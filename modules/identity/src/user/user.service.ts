/**
 * UserService: every rule that changes an outcome of sign-in, session renewal and expiry,
 * sign-out, password change and test-user seeding (plan Shape, hop 2).
 */

import { v4 as uuidv4 } from 'uuid';
import { UnauthorizedError, ValidationError } from '../shared/errors.js';
import { writeAudit } from './user.audit.js';
import { isValidPasswordLength } from './user.password.js';
import { hashRefreshToken, newRefreshToken } from './user.token.js';
import type {
  AccessTokenSigner,
  Clock,
  IdentityLogger,
  PasswordHasher,
  PublicUser,
  SessionGrant,
  SessionStore,
  User,
  UserSession,
  UserStore,
} from './user.types.js';

export const INVALID_CREDENTIALS = 'Invalid email or password';
export const AUTHENTICATION_REQUIRED = 'Authentication required';
export const WRONG_CURRENT_PASSWORD = 'Current password is incorrect';
export const PASSWORD_LENGTH_RULE = 'Password must be 12 to 128 characters';
export const PASSWORD_MUST_DIFFER = 'New password must be different from the current one';


export interface UserServiceDeps {
  users: UserStore;
  sessions: SessionStore;
  hasher: PasswordHasher;
  tokens: AccessTokenSigner;
  clock: Clock;
  logger: IdentityLogger;
  accessTokenTtlSeconds: number;
  sessionIdleTtlSeconds: number;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function publicUser(user: User): PublicUser {
  return { id: user.id, email: user.email, name: user.name };
}

export class UserService {
  // An unknown email still runs one verify against this hash, so a failed sign-in takes about the
  // same time whatever its cause. Hash of a random password nobody knows, made on first use.
  private dummyHash: Promise<string> | null = null;

  constructor(private readonly deps: UserServiceDeps) {}

  private idleDeadline(now: number): number {
    return now + this.deps.sessionIdleTtlSeconds * 1000;
  }

  private async grant(user: User, refreshToken: string): Promise<SessionGrant> {
    return {
      accessToken: await this.deps.tokens.sign(user.id),
      expiresIn: this.deps.accessTokenTtlSeconds,
      refreshToken,
      user: publicUser(user),
    };
  }

  private activeSession(refreshToken: string | undefined): UserSession | null {
    if (!refreshToken) return null;
    const session = this.deps.sessions.findByTokenHash(hashRefreshToken(refreshToken));
    if (!session || session.revokedAt !== null) return null;
    if (session.expiresAt <= this.deps.clock.now()) return null;
    return session;
  }

  async signIn(input: { email: string; password: string; userAgent?: string | undefined }): Promise<SessionGrant> {
    const { users, sessions, hasher, clock, logger } = this.deps;
    const email = normalizeEmail(input.email);
    const user = users.findByEmail(email);

    if (!user) {
      this.dummyHash ??= hasher.hash(newRefreshToken());
      await hasher.verify(await this.dummyHash, input.password);
      writeAudit(logger, { event: 'auth.sign_in', outcome: 'failure', reason: 'unknown_email', email });
      throw new UnauthorizedError(INVALID_CREDENTIALS);
    }
    const matches = await hasher.verify(user.passwordHash, input.password);
    if (!matches || user.status !== 'active') {
      const reason = !matches ? 'wrong_password' : 'user_deleted';
      writeAudit(logger, { event: 'auth.sign_in', outcome: 'failure', reason, userId: user.id, email });
      throw new UnauthorizedError(INVALID_CREDENTIALS);
    }

    const now = clock.now();
    const refreshToken = newRefreshToken();
    sessions.insert({
      id: uuidv4(),
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: this.idleDeadline(now),
      revokedAt: null,
      userAgent: input.userAgent ?? null,
      createdAt: now,
      updatedAt: now,
    });
    users.updateLastLogin(user.id, now);
    writeAudit(logger, { event: 'auth.sign_in', outcome: 'success', userId: user.id, email: user.email });
    return this.grant(user, refreshToken);
  }

  async refresh(refreshToken: string | undefined): Promise<SessionGrant> {
    const { users, sessions, clock } = this.deps;
    const session = this.activeSession(refreshToken);
    const user = session ? users.findById(session.userId) : null;
    if (!session || !user || user.status !== 'active') {
      throw new UnauthorizedError(AUTHENTICATION_REQUIRED);
    }
    const now = clock.now();
    const next = newRefreshToken();
    // Matched on the old hash: of two refreshes with the same cookie, only one rotates.
    if (!sessions.rotate(session.id, session.tokenHash, hashRefreshToken(next), this.idleDeadline(now), now)) {
      throw new UnauthorizedError(AUTHENTICATION_REQUIRED);
    }
    return this.grant(user, next);
  }

  signOut(refreshToken: string | undefined): void {
    const { users, sessions, clock, logger } = this.deps;
    const session = this.activeSession(refreshToken);
    if (!session) {
      writeAudit(logger, { event: 'auth.sign_out', outcome: 'failure', reason: 'no_session' });
      return;
    }
    sessions.revoke(session.id, clock.now());
    const user = users.findById(session.userId);
    writeAudit(logger, {
      event: 'auth.sign_out',
      outcome: 'success',
      userId: session.userId,
      ...(user ? { email: user.email } : {}),
    });
  }

  async changePassword(input: {
    userId: string;
    refreshToken: string | undefined;
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    const { users, sessions, hasher, clock, logger } = this.deps;
    const user = users.findById(input.userId);
    if (!user || user.status !== 'active') throw new UnauthorizedError(AUTHENTICATION_REQUIRED);

    const fail = (reason: 'wrong_current_password' | 'invalid_new_password', detail: string): never => {
      writeAudit(logger, {
        event: 'auth.password_change',
        outcome: 'failure',
        reason,
        userId: user.id,
        email: user.email,
      });
      throw new ValidationError(detail);
    };

    if (!(await hasher.verify(user.passwordHash, input.currentPassword))) {
      fail('wrong_current_password', WRONG_CURRENT_PASSWORD);
    }
    if (!isValidPasswordLength(input.newPassword)) fail('invalid_new_password', PASSWORD_LENGTH_RULE);
    if (input.newPassword === input.currentPassword) fail('invalid_new_password', PASSWORD_MUST_DIFFER);

    const now = clock.now();
    users.updatePasswordHash(user.id, await hasher.hash(input.newPassword), now);
    const current = this.activeSession(input.refreshToken);
    const keepId = current && current.userId === user.id ? current.id : null;
    sessions.revokeOthers(user.id, keepId, now);
    writeAudit(logger, { event: 'auth.password_change', outcome: 'success', userId: user.id, email: user.email });
  }

  /** Creates the user unless one with that email exists; an existing user is left unchanged. */
  async createUserIfMissing(input: { email: string; name: string; password: string }): Promise<'created' | 'skipped'> {
    const { users, hasher, clock } = this.deps;
    const email = normalizeEmail(input.email);
    if (users.findByEmail(email)) return 'skipped';
    const now = clock.now();
    users.insert({
      id: uuidv4(),
      email,
      passwordHash: await hasher.hash(input.password),
      name: input.name,
      status: 'active',
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    });
    return 'created';
  }
}
