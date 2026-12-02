import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeIdentityDatabase, seedTestUsers } from '@capital-care/identity';
import { closeLedgerDatabase } from '@capital-care/ledger';
import { createApp, type AppLogger } from '../src/app.js';
import { migrateAll } from '../src/migrate-all.js';
import { bearerFor } from './support/auth.js';

// Component: the whole API app against a real, disposable database migrated by both modules,
// with the five test users seeded (prefix of 11 characters: passwords are 12 characters long).
const PREFIX = 'Pass-word-0';
const USER1 = 'user1@capital-care.test';
const USER2 = 'user2@capital-care.test';
const VARS = [
  'DB_PATH',
  'AUTH_COOKIE_SECURE',
  'AUTH_SESSION_IDLE_TTL_SECONDS',
  'AUTH_ACCESS_TOKEN_TTL_SECONDS',
] as const;
const saved = Object.fromEntries(VARS.map((name) => [name, process.env[name]]));

let dir: string;
let dbPath: string;
let server: Server | undefined;
let lines: string[];

const logger: AppLogger = {
  info: (record, message) => lines.push(JSON.stringify({ ...record, message })),
  error: (record, message) => lines.push(JSON.stringify({ ...record, message })),
};

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-auth-'));
  dbPath = path.join(dir, 'test.db');
  process.env.DB_PATH = dbPath;
  migrateAll(dbPath);
  lines = [];
  const code = await seedTestUsers({
    env: { DB_PATH: dbPath, TEST_USER_PASSWORD_PREFIX: PREFIX },
    print: () => undefined,
  });
  expect(code).toBe(0);
});

afterEach(async () => {
  const running = server;
  if (running) await new Promise((resolve) => running.close(resolve));
  server = undefined;
  closeLedgerDatabase();
  closeIdentityDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
  for (const name of VARS) {
    const value = saved[name];
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
});

async function start(): Promise<string> {
  const app = createApp({ logger });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server?.address();
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
}

interface Answer {
  status: number;
  text: string;
  body: Record<string, unknown> | null;
  cookies: string[];
}

async function call(
  base: string,
  method: string,
  url: string,
  init: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<Answer> {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...init.headers,
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const text = await response.text();
  let body: Record<string, unknown> | null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    body = null;
  }
  return { status: response.status, text, body, cookies: response.headers.getSetCookie() };
}

function refreshValue(answer: Answer): string {
  const cookie = answer.cookies.find((c) => c.startsWith('cc_refresh='));
  if (!cookie) throw new Error('no cc_refresh cookie');
  return cookie.slice('cc_refresh='.length).split(';')[0] ?? '';
}

async function signIn(base: string, email: string, password: string, userAgent?: string) {
  const answer = await call(base, 'POST', '/auth/sign-in', {
    body: { email, password },
    ...(userAgent ? { headers: { 'user-agent': userAgent } } : {}),
  });
  expect(answer.status).toBe(200);
  return { answer, token: answer.body?.accessToken as string, refresh: refreshValue(answer) };
}

const withCookie = (refresh: string) => ({ headers: { cookie: `cc_refresh=${refresh}` } });
const withToken = (token: string) => ({ authorization: `Bearer ${token}` });

function sessionCount(): number {
  const db = new DatabaseSync(dbPath);
  try {
    return (db.prepare('SELECT count(*) AS n FROM user_session').get() as { n: number }).n;
  } finally {
    db.close();
  }
}

function passwordHashOf(email: string): string {
  const db = new DatabaseSync(dbPath);
  try {
    return (db.prepare('SELECT password_hash AS h FROM user WHERE email = ?').get(email) as { h: string }).h;
  } finally {
    db.close();
  }
}

describe('Base authentication API', () => {
  it('BA1 sign-in answers the token, the user and the refresh cookie', async () => {
    const base = await start();

    const answer = await call(base, 'POST', '/auth/sign-in', {
      body: { email: '  User1@Capital-Care.TEST ', password: `${PREFIX}1` },
    });

    expect(answer.status).toBe(200);
    expect(typeof answer.body?.accessToken).toBe('string');
    expect(answer.body?.expiresIn).toBe(900);
    expect(answer.body?.user).toEqual({ id: expect.any(String), email: USER1, name: 'Test User 1' });
    expect(Object.keys(answer.body ?? {}).sort()).toEqual(['accessToken', 'expiresIn', 'user']);
    expect(answer.text).not.toMatch(/password/i);
    const cookie = answer.cookies.find((c) => c.startsWith('cc_refresh='));
    const attributes = (cookie ?? '').split(';').map((part) => part.trim());
    expect(attributes).toEqual(
      expect.arrayContaining(['HttpOnly', 'SameSite=Strict', 'Path=/auth', 'Max-Age=604800']),
    );
    expect(refreshValue(answer).length).toBeGreaterThan(20);

    // The lifetimes follow the configuration, not the defaults.
    await new Promise((resolve) => server?.close(resolve));
    server = undefined;
    process.env.AUTH_ACCESS_TOKEN_TTL_SECONDS = '120';
    process.env.AUTH_SESSION_IDLE_TTL_SECONDS = '60';
    const configured = await signIn(await start(), USER1, `${PREFIX}1`);
    const claims = JSON.parse(Buffer.from(configured.token.split('.')[1] ?? '', 'base64url').toString()) as {
      iat: number;
      exp: number;
    };
    expect(configured.answer.body?.expiresIn).toBe(120);
    expect(claims.exp - claims.iat).toBe(120);
    const configuredCookie = configured.answer.cookies.find((c) => c.startsWith('cc_refresh=')) ?? '';
    expect(configuredCookie.split(';').map((part) => part.trim())).toContain('Max-Age=60');
  });

  it('BA3 every failed sign-in answers the same 401 with no cookie and no session', async () => {
    const base = await start();
    const db = new DatabaseSync(dbPath);
    db.prepare("UPDATE user SET status = 'deleted' WHERE email = ?").run(USER2);
    db.close();

    const unknown = await call(base, 'POST', '/auth/sign-in', {
      body: { email: 'nobody@capital-care.test', password: `${PREFIX}1` },
    });
    const wrong = await call(base, 'POST', '/auth/sign-in', { body: { email: USER1, password: `${PREFIX}9` } });
    const deleted = await call(base, 'POST', '/auth/sign-in', { body: { email: USER2, password: `${PREFIX}2` } });

    for (const answer of [unknown, wrong, deleted]) {
      expect(answer.status).toBe(401);
      expect(answer.body?.detail).toBe('Invalid email or password');
      expect(answer.cookies).toEqual([]);
    }
    expect(wrong.text).toBe(unknown.text);
    expect(deleted.text).toBe(unknown.text);
    expect(sessionCount()).toBe(0);
  });

  it('BA4 an invalid sign-in body answers 400 ValidationError', async () => {
    const base = await start();

    for (const body of [
      { password: `${PREFIX}1` },
      { email: 'not-an-email', password: `${PREFIX}1` },
      { email: USER1, password: '' },
      { email: '   ', password: `${PREFIX}1` },
    ]) {
      const answer = await call(base, 'POST', '/auth/sign-in', { body });
      expect(answer.status).toBe(400);
      expect(answer.body?.type).toBe('ValidationError');
      expect(typeof answer.body?.detail).toBe('string');
    }
    expect(sessionCount()).toBe(0);
  });

  it('BA5 the refresh cookie is Secure unless AUTH_COOKIE_SECURE is false', async () => {
    const outcomes: Record<string, boolean> = {};
    for (const value of [undefined, 'true', 'false']) {
      if (value === undefined) Reflect.deleteProperty(process.env, 'AUTH_COOKIE_SECURE');
      else process.env.AUTH_COOKIE_SECURE = value;
      const base = await start();
      const { answer } = await signIn(base, USER1, `${PREFIX}1`);
      const cookie = answer.cookies.find((c) => c.startsWith('cc_refresh=')) ?? '';
      outcomes[String(value)] = cookie.split(';').map((p) => p.trim()).includes('Secure');
      await new Promise((resolve) => server?.close(resolve));
      server = undefined;
    }
    expect(outcomes).toEqual({ undefined: true, true: true, false: false });
  });

  it('BA6 each user sees only their own data', async () => {
    const base = await start();
    const one = await signIn(base, USER1, `${PREFIX}1`);
    const two = await signIn(base, USER2, `${PREFIX}2`);

    const created = await call(base, 'POST', '/accounts', { body: { name: 'Savings' }, headers: withToken(one.token) });
    expect(created.status).toBe(201);
    const listedByTwo = await call(base, 'GET', '/accounts', { headers: withToken(two.token) });
    const listedByOne = await call(base, 'GET', '/accounts', { headers: withToken(one.token) });
    const renamedByTwo = await call(base, 'PATCH', `/accounts/${String(created.body?.id)}`, {
      body: { name: 'Mine now' },
      headers: withToken(two.token),
    });

    expect(listedByTwo.body?.accounts).toEqual([]);
    expect((listedByOne.body?.accounts as { name: string }[]).map((a) => a.name)).toEqual(['Savings']);
    expect(renamedByTwo.status).toBe(404);
    expect(created.body?.userId).toBe((one.answer.body?.user as { id: string }).id);
  });

  it('BA7 a data request without a valid token answers 401', async () => {
    const base = await start();
    const { token } = await signIn(base, USER1, `${PREFIX}1`);
    const userId = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()).sub as string;
    const cases: Record<string, Record<string, string>> = {
      none: {},
      'X-User-Id only': { 'x-user-id': 'alice' },
      malformed: { authorization: 'Bearer not-a-token' },
      'other secret': { authorization: bearerFor(userId, { secret: 'another-secret-0123456789abcdefghijkl' }) },
      expired: { authorization: bearerFor(userId, { expiresInSeconds: -1 }) },
      'no expiry': { authorization: bearerFor(userId, { withoutExpiry: true }) },
    };

    for (const route of ['/categories', '/accounts', '/transactions?month=2026-12']) {
      for (const [name, headers] of Object.entries(cases)) {
        const answer = await call(base, 'GET', route, { headers });
        expect({ route, name, status: answer.status, body: answer.body }).toEqual({
          route,
          name,
          status: 401,
          body: { type: 'UnauthorizedError', detail: 'Authentication required' },
        });
      }
      const valid = await call(base, 'GET', route, { headers: withToken(token) });
      expect(valid.status).toBe(200);
    }
  });

  it('BA11 no route creates a user', async () => {
    const base = await start();
    const { token } = await signIn(base, USER1, `${PREFIX}1`);
    const body = { email: 'new@capital-care.test', password: 'new-password-1', name: 'New' };

    expect((await call(base, 'POST', '/users', { body })).status).toBe(404);
    expect((await call(base, 'POST', '/users', { body, headers: withToken(token) })).status).toBe(404);
    expect((await call(base, 'POST', '/auth/users', { body })).status).toBe(404);
    expect((await call(base, 'POST', '/auth/sign-up', { body })).status).toBe(404);
  });

  it('BA13 refresh rotates the cookie and the old value stops working', async () => {
    const base = await start();
    const { refresh } = await signIn(base, USER1, `${PREFIX}1`);

    const renewed = await call(base, 'POST', '/auth/refresh', withCookie(refresh));
    const reused = await call(base, 'POST', '/auth/refresh', withCookie(refresh));

    expect(renewed.status).toBe(200);
    expect(typeof renewed.body?.accessToken).toBe('string');
    expect(renewed.body?.expiresIn).toBe(900);
    expect(refreshValue(renewed)).not.toBe(refresh);
    expect(reused.status).toBe(401);
    const next = await call(base, 'POST', '/auth/refresh', withCookie(refreshValue(renewed)));
    expect(next.status).toBe(200);
    const data = await call(base, 'GET', '/accounts', { headers: withToken(renewed.body?.accessToken as string) });
    expect(data.status).toBe(200);
  });

  it('BA14 refresh without an active session answers 401 and clears the cookie', async () => {
    const base = await start();
    const expired = await signIn(base, USER1, `${PREFIX}1`);
    const revoked = await signIn(base, USER2, `${PREFIX}2`);
    const db = new DatabaseSync(dbPath);
    db.prepare('UPDATE user_session SET expires_at = ? WHERE user_id = (SELECT id FROM user WHERE email = ?)').run(
      Date.now() - 1000,
      USER1,
    );
    db.close();
    await call(base, 'POST', '/auth/sign-out', withCookie(revoked.refresh));

    const answers = {
      none: await call(base, 'POST', '/auth/refresh'),
      unknown: await call(base, 'POST', '/auth/refresh', withCookie('not-a-session')),
      expired: await call(base, 'POST', '/auth/refresh', withCookie(expired.refresh)),
      revoked: await call(base, 'POST', '/auth/refresh', withCookie(revoked.refresh)),
    };

    for (const [name, answer] of Object.entries(answers)) {
      expect({ name, status: answer.status }).toEqual({ name, status: 401 });
      const cookie = answer.cookies.find((c) => c.startsWith('cc_refresh=')) ?? '';
      expect(cookie.split(';').map((p) => p.trim())).toEqual(
        expect.arrayContaining(['cc_refresh=', 'Max-Age=0', 'Path=/auth']),
      );
    }
  });

  it('BA15 sign-out ends the session on the server', async () => {
    const base = await start();
    const { refresh } = await signIn(base, USER1, `${PREFIX}1`);

    const out = await call(base, 'POST', '/auth/sign-out', withCookie(refresh));

    expect(out.status).toBe(204);
    expect(out.cookies.some((c) => c.startsWith('cc_refresh=;') && c.includes('Max-Age=0'))).toBe(true);
    const db = new DatabaseSync(dbPath);
    const row = db.prepare('SELECT revoked_at AS r FROM user_session').get() as { r: number | null };
    db.close();
    expect(row.r).toEqual(expect.any(Number));
    expect((await call(base, 'POST', '/auth/refresh', withCookie(refresh))).status).toBe(401);
  });

  it('BA16 sign-out without a session still answers 204 and clears the cookie', async () => {
    const base = await start();

    for (const answer of [
      await call(base, 'POST', '/auth/sign-out'),
      await call(base, 'POST', '/auth/sign-out', withCookie('unknown-value')),
    ]) {
      expect(answer.status).toBe(204);
      expect(answer.cookies.some((c) => c.startsWith('cc_refresh=;') && c.includes('Max-Age=0'))).toBe(true);
    }
  });

  it('BA17 two devices refresh and sign out independently', async () => {
    const base = await start();
    const laptop = await signIn(base, USER1, `${PREFIX}1`, 'laptop');
    const phone = await signIn(base, USER1, `${PREFIX}1`, 'phone');

    const laptopRenewed = await call(base, 'POST', '/auth/refresh', withCookie(laptop.refresh));
    const phoneRenewed = await call(base, 'POST', '/auth/refresh', withCookie(phone.refresh));
    expect([laptopRenewed.status, phoneRenewed.status]).toEqual([200, 200]);

    await call(base, 'POST', '/auth/sign-out', withCookie(refreshValue(laptopRenewed)));

    expect((await call(base, 'POST', '/auth/refresh', withCookie(refreshValue(laptopRenewed)))).status).toBe(401);
    expect((await call(base, 'POST', '/auth/refresh', withCookie(refreshValue(phoneRenewed)))).status).toBe(200);
  });

  it('BA18 changing the password keeps this session and ends the others', async () => {
    const base = await start();
    const a = await signIn(base, USER1, `${PREFIX}1`);
    const b = await signIn(base, USER1, `${PREFIX}1`);
    const newPassword = 'brand-new-password';

    const changed = await call(base, 'POST', '/auth/password', {
      body: { currentPassword: `${PREFIX}1`, newPassword },
      headers: { ...withToken(a.token), cookie: `cc_refresh=${a.refresh}` },
    });

    expect(changed.status).toBe(204);
    expect((await call(base, 'POST', '/auth/sign-in', { body: { email: USER1, password: `${PREFIX}1` } })).status).toBe(401);
    expect((await call(base, 'POST', '/auth/sign-in', { body: { email: USER1, password: newPassword } })).status).toBe(200);
    expect((await call(base, 'POST', '/auth/refresh', withCookie(a.refresh))).status).toBe(200);
    expect((await call(base, 'POST', '/auth/refresh', withCookie(b.refresh))).status).toBe(401);
  });

  it('BA19 a wrong current password changes nothing', async () => {
    const base = await start();
    const { token } = await signIn(base, USER1, `${PREFIX}1`);
    const before = passwordHashOf(USER1);

    const answer = await call(base, 'POST', '/auth/password', {
      body: { currentPassword: 'not-my-password', newPassword: 'brand-new-password' },
      headers: withToken(token),
    });

    expect(answer.status).toBe(400);
    expect(answer.body?.detail).toBe('Current password is incorrect');
    expect(passwordHashOf(USER1)).toBe(before);
    expect((await call(base, 'POST', '/auth/sign-in', { body: { email: USER1, password: `${PREFIX}1` } })).status).toBe(200);
  });

  it('BA21 changing the password needs a valid token', async () => {
    const base = await start();
    const body = { currentPassword: `${PREFIX}1`, newPassword: 'brand-new-password' };

    expect((await call(base, 'POST', '/auth/password', { body })).status).toBe(401);
    expect((await call(base, 'POST', '/auth/password', { body, headers: { authorization: 'Bearer nope' } })).status).toBe(401);
    expect(
      (await call(base, 'POST', '/auth/password', { body, headers: { authorization: bearerFor('ghost', { expiresInSeconds: -1 }) } }))
        .status,
    ).toBe(401);
  });

  it('BA22 passwords are stored only as Argon2id hashes', async () => {
    const base = await start();
    const seeded = passwordHashOf(USER1);
    expect(seeded.startsWith('$argon2id$')).toBe(true);
    expect(seeded).not.toBe(`${PREFIX}1`);
    expect(seeded).not.toContain(`${PREFIX}1`);

    const { token } = await signIn(base, USER1, `${PREFIX}1`);
    await call(base, 'POST', '/auth/password', {
      body: { currentPassword: `${PREFIX}1`, newPassword: 'brand-new-password' },
      headers: withToken(token),
    });

    const changed = passwordHashOf(USER1);
    expect(changed.startsWith('$argon2id$')).toBe(true);
    expect(changed).not.toContain('brand-new-password');
  });

  it('BA26 no password or token reaches the log', async () => {
    const base = await start();
    const newPassword = 'brand-new-password';
    const failed = await call(base, 'POST', '/auth/sign-in', { body: { email: USER1, password: 'wrong-password-77' } });
    expect(failed.status).toBe(401);
    const { token, refresh } = await signIn(base, USER1, `${PREFIX}1`);
    const renewed = await call(base, 'POST', '/auth/refresh', withCookie(refresh));
    const token2 = renewed.body?.accessToken as string;
    const refresh2 = refreshValue(renewed);
    await call(base, 'POST', '/auth/password', {
      body: { currentPassword: `${PREFIX}1`, newPassword },
      headers: { ...withToken(token2), cookie: `cc_refresh=${refresh2}` },
    });
    await call(base, 'POST', '/auth/sign-out', withCookie(refresh2));

    const log = lines.join('\n');
    expect(lines.length).toBeGreaterThanOrEqual(4);
    // JWTs share their first characters (the encoded header), so a token is checked from its payload on.
    const secrets = [`${PREFIX}1`, 'wrong-password-77', newPassword, refresh, refresh2];
    for (const jwt of [token, token2]) secrets.push(jwt, jwt.split('.')[1] ?? '', jwt.split('.')[2] ?? '');
    for (const secret of secrets) {
      expect(log).not.toContain(secret);
      expect(log).not.toContain(secret.slice(0, 8));
    }
  });
});
