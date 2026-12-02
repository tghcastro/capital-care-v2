/**
 * Explicit migration step
 *
 * Applies pending database migrations, then exits. Run before the server
 * starts (see Dockerfile CMD and `pnpm db:migrate`). Never called by main.ts.
 * When migrations are pending on an existing database, it backs the database up
 * first and applies nothing if the backup fails (CAP-37).
 *
 * The ledger's migrations run first, then the identity module's (CAP-5): the
 * ledger's 0005 drops its empty `user` table before the identity module creates
 * its own.
 */

import { runMigrateCommand } from '@capital-care/ledger';
import { migrateAll } from './migrate-all.js';

process.exitCode = await runMigrateCommand(undefined, migrateAll);
