import type {
  AccessTokenSigner,
  Clock,
  IdentityLogger,
  PasswordHasher,
  SessionStore,
  User,
  UserSession,
  UserStore,
} from '../../user.types.js';
import { UserService } from '../../user.service.js';

export class InMemoryUsers implements UserStore {
  readonly rows = new Map<string, User>();
  findByEmail(email: string): User | null {
    return [...this.rows.values()].find((u) => u.email === email) ?? null;
  }
  findById(id: string): User | null {
    return this.rows.get(id) ?? null;
  }
  insert(user: User): void {
    this.rows.set(user.id, { ...user });
  }
  updatePasswordHash(id: string, passwordHash: string, now: number): void {
    const user = this.rows.get(id);
    if (user) this.rows.set(id, { ...user, passwordHash, updatedAt: now });
  }
  updateLastLogin(id: string, now: number): void {
    const user = this.rows.get(id);
    if (user) this.rows.set(id, { ...user, lastLoginAt: now, updatedAt: now });
  }
}

export class InMemorySessions implements SessionStore {
  readonly rows = new Map<string, UserSession>();
  insert(session: UserSession): void {
    this.rows.set(session.id, { ...session });
  }
  findByTokenHash(tokenHash: string): UserSession | null {
    return [...this.rows.values()].find((s) => s.tokenHash === tokenHash) ?? null;
  }
  rotate(id: string, oldHash: string, newHash: string, expiresAt: number, now: number): boolean {
    const row = this.rows.get(id);
    if (!row || row.tokenHash !== oldHash || row.revokedAt !== null) return false;
    this.rows.set(id, { ...row, tokenHash: newHash, expiresAt, updatedAt: now });
    return true;
  }
  revoke(id: string, now: number): void {
    const row = this.rows.get(id);
    if (row && row.revokedAt === null) this.rows.set(id, { ...row, revokedAt: now, updatedAt: now });
  }
  revokeOthers(userId: string, keepId: string | null, now: number): void {
    for (const row of this.rows.values()) {
      if (row.userId === userId && row.id !== keepId && row.revokedAt === null) {
        this.rows.set(row.id, { ...row, revokedAt: now, updatedAt: now });
      }
    }
  }
}

/** A readable stand-in for Argon2: `hashed:<password>`. */
export const fakeHasher: PasswordHasher = {
  hash: (password) => Promise.resolve(`hashed:${password}`),
  verify: (hash, password) => Promise.resolve(hash === `hashed:${password}`),
};

export const fakeTokens: AccessTokenSigner = { sign: (userId) => Promise.resolve(`token-for-${userId}`) };

export class FixedClock implements Clock {
  constructor(public time: number) {}
  now(): number {
    return this.time;
  }
  advanceSeconds(seconds: number): void {
    this.time += seconds * 1000;
  }
}

export class CapturingLogger implements IdentityLogger {
  readonly records: Record<string, unknown>[] = [];
  info(record: Record<string, unknown>): void {
    this.records.push(record);
  }
}

export function identityHarness(options: { idleTtlSeconds?: number; accessTtlSeconds?: number } = {}) {
  const users = new InMemoryUsers();
  const sessions = new InMemorySessions();
  const clock = new FixedClock(Date.parse('2026-12-01T10:00:00Z'));
  const logger = new CapturingLogger();
  const service = new UserService({
    users,
    sessions,
    hasher: fakeHasher,
    tokens: fakeTokens,
    clock,
    logger,
    accessTokenTtlSeconds: options.accessTtlSeconds ?? 900,
    sessionIdleTtlSeconds: options.idleTtlSeconds ?? 604_800,
  });
  return { users, sessions, clock, logger, service };
}

export function addUser(
  users: InMemoryUsers,
  overrides: Partial<User> & { id: string; email: string; password: string },
): User {
  const { password, ...rest } = overrides;
  const user: User = {
    name: 'Test User',
    status: 'active',
    lastLoginAt: null,
    createdAt: 0,
    updatedAt: 0,
    passwordHash: `hashed:${password}`,
    ...rest,
  };
  users.insert(user);
  return user;
}
