import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

// The identity module's own connection to the shared database file (plan door 8).
let sqliteInstance: Database.Database | null = null;
let dbInstance: BetterSQLite3Database | null = null;

export function getDatabase(dbPath: string): BetterSQLite3Database {
  if (!dbInstance) {
    const sqlite = new Database(dbPath);
    sqlite.pragma('foreign_keys = ON');
    sqliteInstance = sqlite;
    dbInstance = drizzle(sqlite);
  }
  return dbInstance;
}

export function closeDatabase(): void {
  if (sqliteInstance) sqliteInstance.close();
  sqliteInstance = null;
  dbInstance = null;
}
