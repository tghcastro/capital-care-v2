import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateLedgerDatabase } from '../../shared/persistence/migrate.js';

// Integration on real SQLite: migration 0006 (CAP-11, door 1) on a database migrated to 0005.
const MIGRATIONS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../shared/persistence/migrations'
);

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-0006-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the migrations folder holding only the first `count` migrations. */
function migrationsUpTo(count: number): string {
  const folder = path.join(dir, 'migrations');
  fs.mkdirSync(path.join(folder, 'meta'), { recursive: true });
  const journal = JSON.parse(
    fs.readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  journal.entries = journal.entries.slice(0, count);
  fs.writeFileSync(path.join(folder, 'meta/_journal.json'), JSON.stringify(journal));
  for (const { tag } of journal.entries) {
    fs.copyFileSync(path.join(MIGRATIONS, `${tag}.sql`), path.join(folder, `${tag}.sql`));
  }
  return folder;
}

describe('transfer migration', () => {
  it('TR29 migration 0006 makes every existing transaction an entry with no destination', () => {
    const file = path.join(dir, 'ledger.db');
    migrateLedgerDatabase(file, migrationsUpTo(6));

    const before = new Database(file);
    before.exec(`
      INSERT INTO "transaction" (id, userId, startDate, createdAt, updatedAt) VALUES
        ('chair', 'alice', '2026-11-10', 0, 0);
      INSERT INTO transaction_revision (transactionId, effectiveFrom, description, categoryId, accountId, type, amount) VALUES
        ('chair', '2026-11-10', 'New office chair', NULL, NULL, 'debit', '229');
      INSERT INTO transaction_settlement (transactionId, occurrenceDate, description, categoryId, accountId, type, amount, settledAt) VALUES
        ('chair', '2026-11-10', 'New office chair', NULL, NULL, 'debit', '229', 0);
    `);
    before.close();

    migrateLedgerDatabase(file, MIGRATIONS);

    const after = new Database(file);
    try {
      expect(after.prepare('SELECT kind FROM "transaction"').all()).toEqual([{ kind: 'entry' }]);
      expect(after.prepare('SELECT destinationAccountId FROM transaction_revision').all()).toEqual([
        { destinationAccountId: null },
      ]);
      expect(after.prepare('SELECT destinationAccountId FROM transaction_settlement').all()).toEqual([
        { destinationAccountId: null },
      ]);
    } finally {
      after.close();
    }
  });
});
