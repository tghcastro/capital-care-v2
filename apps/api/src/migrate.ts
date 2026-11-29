/**
 * Explicit migration step
 *
 * Applies pending database migrations, then exits. Run before the server
 * starts (see Dockerfile CMD and `pnpm db:migrate`). Never called by main.ts.
 * When migrations are pending on an existing database, it backs the database up
 * first and applies nothing if the backup fails (CAP-37).
 */

import { runMigrateCommand } from '@capital-care/ledger';

process.exitCode = await runMigrateCommand();
