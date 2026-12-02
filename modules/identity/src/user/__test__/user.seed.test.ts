import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { verify } from '@node-rs/argon2';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeIdentityDatabase, migrateIdentity, seedTestUsers } from '../../index.js';

// Integration: the seed on a disposable, migrated database; what it prints is captured.
let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-seed-'));
  dbPath = path.join(dir, 'test.db');
  migrateIdentity(dbPath);
});

afterEach(() => {
  closeIdentityDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Row {
  email: string;
  name: string;
  status: string;
  password_hash: string;
}

function rows(): Row[] {
  const db = new DatabaseSync(dbPath);
  try {
    return db.prepare('SELECT email, name, status, password_hash FROM user ORDER BY email').all() as unknown as Row[];
  } finally {
    db.close();
  }
}

async function seed(prefix: string | undefined): Promise<{ code: number; printed: string[] }> {
  const printed: string[] = [];
  const env: Record<string, string | undefined> = { DB_PATH: dbPath };
  if (prefix !== undefined) env.TEST_USER_PASSWORD_PREFIX = prefix;
  const code = await seedTestUsers({ env, print: (line) => printed.push(line) });
  return { code, printed };
}

const EMAILS = [1, 2, 3, 4, 5].map((n) => `user${n}@capital-care.test`);

describe('Test user seed', () => {
  it('BA27 the seed creates five test users', async () => {
    const prefix = 'Prefix-0123'; // 11 characters: `<prefix>1` is 12

    const { code, printed } = await seed(prefix);

    expect(code).toBe(0);
    expect(printed).toEqual(EMAILS.map((email) => `created ${email}`));
    const created = rows();
    expect(created.map((r) => [r.email, r.name, r.status])).toEqual(
      EMAILS.map((email, i) => [email, `Test User ${i + 1}`, 'active']),
    );
    for (const [i, row] of created.entries()) {
      expect(await verify(row.password_hash, `${prefix}${i + 1}`)).toBe(true);
      expect(await verify(row.password_hash, `${prefix}${((i + 1) % 5) + 1}`)).toBe(false);
    }
  });

  it('BA28 running the seed again skips existing users', async () => {
    await seed('Prefix-0123');
    const before = rows();

    const { code, printed } = await seed('Other-prefix-99');

    expect(code).toBe(0);
    expect(printed).toEqual(EMAILS.map((email) => `skipped ${email} (already exists)`));
    expect(rows()).toEqual(before);
  });

  it('BA29 the seed refuses a missing or short prefix and creates nobody', async () => {
    // Six emoji are 12 UTF-16 units but 6 characters: <prefix><n> is 7 characters long.
    for (const prefix of [undefined, '', 'Prefix-012', '😀'.repeat(6)]) {
      const { code, printed } = await seed(prefix);
      expect(code).toBe(1);
      expect(printed).toHaveLength(1);
      expect(printed[0]).toMatch(/TEST_USER_PASSWORD_PREFIX/);
      expect(rows()).toEqual([]);
    }
  });
});
