import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateAll } from '../src/migrate-all.js';

// Integration: a database at the ledger's migration 0004 (the last before CAP-5), then the
// migration step's migrations (ledger then identity) once and twice.
const LEDGER_MIGRATIONS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../modules/ledger/src/shared/persistence/migrations',
);

let dir: string;
let dbPath: string;

/**
 * Applies the ledger's migrations 0000 to 0004 and records them the way Drizzle's migrator does
 * (one row per file: SHA-256 of its SQL, the journal's `when`), so the next run starts at 0005.
 */
function ledgerUpTo0004(file: string): void {
  const journal = JSON.parse(fs.readFileSync(path.join(LEDGER_MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string; when: number }[];
  };
  const entries = journal.entries.filter((entry) => /^000[0-4]_/.test(entry.tag));
  expect(entries).toHaveLength(5);
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE "__drizzle_migrations" (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)');
    for (const entry of entries) {
      const sql = fs.readFileSync(path.join(LEDGER_MIGRATIONS, `${entry.tag}.sql`), 'utf8');
      for (const statement of sql.split('--> statement-breakpoint')) db.exec(statement);
      db.prepare('INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)').run(
        createHash('sha256').update(sql).digest('hex'),
        entry.when,
      );
    }
  } finally {
    db.close();
  }
}

function snapshot() {
  const db = new DatabaseSync(dbPath);
  try {
    return {
      schema: db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all(),
      ledgerMigrations: (db.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get() as { n: number }).n,
      identityMigrations: (
        db.prepare('SELECT count(*) AS n FROM __drizzle_migrations_identity').get() as { n: number }
      ).n,
      accounts: db.prepare('SELECT id, userId, name FROM account').all(),
    };
  } finally {
    db.close();
  }
}

function columnsOf(table: string): string[] {
  const db = new DatabaseSync(dbPath);
  try {
    return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
  } finally {
    db.close();
  }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-migration-'));
  dbPath = path.join(dir, 'test.db');
  ledgerUpTo0004(dbPath);
  const sqlite = new DatabaseSync(dbPath);
  // Rows of the free-text acting user stay in place (test data, plan "stored data").
  sqlite
    .prepare("INSERT INTO account (id, userId, name, nameKey, createdAt, updatedAt) VALUES ('a1', 'alice', 'Money', 'money', 0, 0)")
    .run();
  expect((sqlite.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'user'").get() as { n: number }).n).toBe(1);
  sqlite.close();
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('Identity migrations', () => {
  it('BA45 one migration run moves the user table to the identity module', () => {
    migrateAll(dbPath);

    const after = snapshot();
    expect(after.ledgerMigrations).toBe(6);
    expect(after.identityMigrations).toBe(1);
    expect(columnsOf('user').sort()).toEqual(
      ['created_at', 'email', 'id', 'last_login_at', 'name', 'password_hash', 'status', 'updated_at'],
    );
    expect(columnsOf('user_session').sort()).toEqual(
      ['created_at', 'expires_at', 'id', 'revoked_at', 'token_hash', 'updated_at', 'user_agent', 'user_id'],
    );
    const names = (after.schema as { name: string }[]).map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['user_email_unique', 'user_session_token_hash_unique']));
    expect(names).not.toContain('user_created_at_idx');
    expect(after.accounts).toEqual([{ id: 'a1', userId: 'alice', name: 'Money' }]);
  });

  it('BA45 running the migrations again changes nothing', () => {
    migrateAll(dbPath);
    const first = snapshot();

    migrateAll(dbPath);

    expect(snapshot()).toEqual(first);
  });
});
