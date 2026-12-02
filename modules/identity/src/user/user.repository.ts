import { and, eq, isNull, ne } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { userSessionTable, userTable } from './user.entity.js';
import type { SessionStore, User, UserSession, UserStore } from './user.types.js';

export class UserRepository implements UserStore {
  constructor(private readonly db: BetterSQLite3Database) {}

  findByEmail(email: string): User | null {
    return this.db.select().from(userTable).where(eq(userTable.email, email)).get() ?? null;
  }

  findById(id: string): User | null {
    return this.db.select().from(userTable).where(eq(userTable.id, id)).get() ?? null;
  }

  insert(user: User): void {
    this.db.insert(userTable).values(user).run();
  }

  updatePasswordHash(id: string, passwordHash: string, now: number): void {
    this.db.update(userTable).set({ passwordHash, updatedAt: now }).where(eq(userTable.id, id)).run();
  }

  updateLastLogin(id: string, now: number): void {
    this.db.update(userTable).set({ lastLoginAt: now, updatedAt: now }).where(eq(userTable.id, id)).run();
  }
}

export class SessionRepository implements SessionStore {
  constructor(private readonly db: BetterSQLite3Database) {}

  insert(session: UserSession): void {
    this.db.insert(userSessionTable).values(session).run();
  }

  findByTokenHash(tokenHash: string): UserSession | null {
    return (
      this.db.select().from(userSessionTable).where(eq(userSessionTable.tokenHash, tokenHash)).get() ??
      null
    );
  }

  rotate(id: string, oldHash: string, newHash: string, expiresAt: number, now: number): boolean {
    const result = this.db
      .update(userSessionTable)
      .set({ tokenHash: newHash, expiresAt, updatedAt: now })
      .where(
        and(
          eq(userSessionTable.id, id),
          eq(userSessionTable.tokenHash, oldHash),
          isNull(userSessionTable.revokedAt),
        ),
      )
      .run();
    return result.changes === 1;
  }

  revoke(id: string, now: number): void {
    this.db
      .update(userSessionTable)
      .set({ revokedAt: now, updatedAt: now })
      .where(and(eq(userSessionTable.id, id), isNull(userSessionTable.revokedAt)))
      .run();
  }

  revokeOthers(userId: string, keepId: string | null, now: number): void {
    const others = keepId === null ? undefined : ne(userSessionTable.id, keepId);
    this.db
      .update(userSessionTable)
      .set({ revokedAt: now, updatedAt: now })
      .where(and(eq(userSessionTable.userId, userId), isNull(userSessionTable.revokedAt), others))
      .run();
  }
}
