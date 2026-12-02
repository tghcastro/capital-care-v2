/**
 * Schema migrations of the identity module
 *
 * Same database file as the ledger, its own migrations folder and its own migrations table
 * (plan door 8). Run by the migration step (apps/api `migrate.ts`) after the ledger's.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

// Compiled file lives in dist/shared/persistence/; migrations are copied next to it.
export const MIGRATIONS_FOLDER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'migrations',
);
export const MIGRATIONS_TABLE = '__drizzle_migrations_identity';

export function migrateIdentityDatabase(
  dbPath: string,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): void {
  const sqlite = new Database(dbPath);
  try {
    sqlite.pragma('foreign_keys = ON');
    migrate(drizzle(sqlite), { migrationsFolder, migrationsTable: MIGRATIONS_TABLE });
  } finally {
    sqlite.close();
  }
}
