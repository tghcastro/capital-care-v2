import { migrateIdentity } from '@capital-care/identity';
import { migrateLedger } from '@capital-care/ledger';

/**
 * Every module's migrations on one database file, in order: the ledger's first (its 0005 drops the
 * empty `user` table), then the identity module's (creates `user` and `user_session`).
 */
export function migrateAll(dbPath: string): void {
  migrateLedger(dbPath);
  migrateIdentity(dbPath);
}
