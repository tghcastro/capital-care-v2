import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateLedgerDatabase } from '../../shared/persistence/migrate.js';

// Integration on real SQLite: migration 0004 (CAP-9, door 2, AD-017) on a database migrated to 0003.
const MIGRATIONS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../shared/persistence/migrations'
);

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-0004-'));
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
  ) as {
    entries: { tag: string }[];
  };
  journal.entries = journal.entries.slice(0, count);
  fs.writeFileSync(path.join(folder, 'meta/_journal.json'), JSON.stringify(journal));
  for (const { tag } of journal.entries) {
    fs.copyFileSync(path.join(MIGRATIONS, `${tag}.sql`), path.join(folder, `${tag}.sql`));
  }
  return folder;
}

describe('Migration 0004', () => {
  it('TD28 deletes the settlements of series and keeps those of one-offs', () => {
    const file = path.join(dir, 'ledger.db');
    migrateLedgerDatabase(file, migrationsUpTo(4));

    const before = new Database(file);
    before.exec(`
      INSERT INTO "transaction" (id, userId, startDate, frequency, instalmentStartNumber, instalmentTotal, createdAt, updatedAt) VALUES
        ('gym', 'alice', '2026-11-05', 'monthly', NULL, NULL, 0, 0),
        ('sofa', 'alice', '2027-01-10', 'monthly', 1, 12, 0, 0),
        ('chair', 'alice', '2026-11-10', NULL, NULL, NULL, 0, 0);
      INSERT INTO transaction_revision (transactionId, effectiveFrom, description, categoryId, accountId, type, amount) VALUES
        ('gym', '2026-11-05', 'Gym', NULL, NULL, 'debit', '50'),
        ('sofa', '2027-01-10', 'Sofa', NULL, NULL, 'debit', '300'),
        ('chair', '2026-11-10', 'New office chair', NULL, NULL, 'debit', '229');
      INSERT INTO transaction_settlement (transactionId, occurrenceDate, description, categoryId, accountId, type, amount, settledAt) VALUES
        ('gym', '2026-11-05', 'Gym', NULL, NULL, 'debit', '50', 0),
        ('sofa', '2027-01-10', 'Sofa', NULL, NULL, 'debit', '300', 0),
        ('chair', '2026-11-10', 'New office chair', NULL, NULL, 'debit', '229', 0);
    `);
    before.close();

    migrateLedgerDatabase(file, MIGRATIONS);

    const after = new Database(file);
    try {
      expect(
        after
          .prepare('SELECT transactionId FROM transaction_settlement ORDER BY transactionId')
          .all()
      ).toEqual([{ transactionId: 'chair' }]);
      expect(after.prepare('SELECT COUNT(*) AS n FROM transaction_revision').get()).toEqual({
        n: 3,
      });
      const columns = (
        after.prepare('PRAGMA table_info("transaction")').all() as { name: string }[]
      ).map((c) => c.name);
      expect(columns).toEqual(
        expect.arrayContaining([
          'notes',
          'fromDate',
          'formerInstalmentNumber',
          'formerInstalmentTotal',
        ])
      );
      expect(
        after.prepare(`SELECT notes, fromDate FROM "transaction" WHERE id = 'gym'`).get()
      ).toEqual({
        notes: null,
        fromDate: null,
      });
    } finally {
      after.close();
    }
  });
});
