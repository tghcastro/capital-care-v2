import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeLedgerDatabase, DomainError, migrateLedger } from '@capital-care/ledger';
import { createApp } from '../src/app.js';
import { createErrorHandler } from '../src/middleware/error-handler.js';
import { bearerFor } from './support/auth.js';

// Component: the whole API app on a disposable database, with a fake logger that keeps every record.
// Errors no route throws today are thrown from a small app that mounts the same final handler.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const GENERIC_BODY_KEYS = ['detail', 'instance', 'reference', 'status', 'title', 'type'];

interface LogEntry {
  level: 'info' | 'error';
  record: Record<string, unknown>;
  message: string;
}

let dir: string;
let dbPath: string;
let entries: LogEntry[];
const servers: Server[] = [];
const savedDbPath = process.env.DB_PATH;

const logger = {
  info: (record: Record<string, unknown>, message: string) =>
    void entries.push({ level: 'info', record, message }),
  error: (record: Record<string, unknown>, message: string) =>
    void entries.push({ level: 'error', record, message }),
};
const errorRecords = () => entries.filter((entry) => entry.level === 'error');

/** The one error record written so far; fails the test when there is not exactly one. */
function onlyErrorRecord(): Record<string, unknown> {
  const records = errorRecords();
  expect(records).toHaveLength(1);
  const [entry] = records;
  if (!entry) throw new Error('no error record');
  return entry.record;
}

async function listen(app: express.Express): Promise<string> {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  servers.push(server);
  const address = server.address();
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
}

class KaboomError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'KaboomError';
  }
}

class TeapotError extends DomainError {
  readonly statusCode = 418;
}

/** A small app with the real final handler and routes that throw what no route throws today. */
async function startThrowingApp(): Promise<string> {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.get('/kaboom', () => {
    throw new KaboomError('secret-internal-detail', { cause: new Error('disk I/O error') });
  });
  app.post('/failed-query', () => {
    // Shaped as drizzle-orm's DrizzleQueryError: its message ends with the query's parameter values.
    const cause = Object.assign(new Error('disk I/O error'), {
      name: 'SqliteError',
      code: 'SQLITE_IOERR',
    });
    const error = new Error(
      'Failed query: insert into "transaction_revision" ("amount", "description") values (?, ?)\nparams: 12345,Salary',
      { cause }
    );
    error.name = 'DrizzleQueryError';
    throw error;
  });
  app.get('/long-query', () => {
    const columns = Array.from({ length: 400 }, (_, i) => `"column_${i}"`).join(', ');
    throw new Error(`Failed query: select ${columns} from "transaction_revision"\nparams: 12345`);
  });
  app.get('/deep-cause', () => {
    let error = new Error('level 8');
    for (let level = 7; level >= 0; level -= 1)
      error = new Error(`level ${level}`, { cause: error });
    throw error;
  });
  app.get('/looping-cause', () => {
    const error = new Error('loops');
    error.cause = error;
    throw error;
  });
  app.get('/thrown-string', () => {
    throw 'secret-string-value 987.65';
  });
  app.get('/domain', () => {
    throw new TeapotError('Category not found here');
  });
  app.use(createErrorHandler(logger));
  return listen(app);
}

async function send(
  base: string,
  method: string,
  url: string,
  init: { body?: string; headers?: Record<string, string> } = {}
) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: { authorization: bearerFor('alice'), ...init.headers },
    ...(init.body === undefined ? {} : { body: init.body }),
  });
  const text = await response.text();
  return {
    status: response.status,
    text,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
}

const json = (base: string, method: string, url: string, body: unknown) =>
  send(base, method, url, {
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });

function expectGeneric500(
  response: { status: number; body: Record<string, unknown> | null },
  instance: string
) {
  expect(response.status).toBe(500);
  expect(Object.keys(response.body ?? {}).sort()).toEqual(GENERIC_BODY_KEYS);
  expect(response.body).toMatchObject({
    type: 'about:blank',
    title: 'Internal Server Error',
    status: 500,
    detail: 'Something went wrong',
    instance,
  });
  expect(response.body?.reference).toMatch(UUID);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-errors-'));
  dbPath = path.join(dir, 'test.db');
  process.env.DB_PATH = dbPath;
  migrateLedger(dbPath);
  entries = [];
});

afterEach(async () => {
  vi.restoreAllMocks();
  while (servers.length) {
    const server = servers.pop();
    if (server) await new Promise((resolve) => server.close(resolve));
  }
  closeLedgerDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
  if (savedDbPath === undefined) Reflect.deleteProperty(process.env, 'DB_PATH');
  else process.env.DB_PATH = savedDbPath;
});

describe('API error handling', () => {
  it('EH1 the database closed while listing transactions answers 500 with the generic body and a UUID reference', async () => {
    const base = await listen(createApp({ logger }));
    closeLedgerDatabase();

    const response = await send(base, 'GET', '/transactions?month=2026-11');

    expectGeneric500(response, '/transactions?month=2026-11');
    expect(response.text).not.toMatch(/database|TypeError|connection/i);
  });

  it('EH1 a thrown KaboomError leaks no message, type name or stack frame', async () => {
    const base = await startThrowingApp();

    const response = await send(base, 'GET', '/kaboom');

    expectGeneric500(response, '/kaboom');
    expect(response.text).not.toContain('secret-internal-detail');
    expect(response.text).not.toContain('KaboomError');
    expect(response.text).not.toContain('disk I/O error');
    expect(response.text).not.toMatch(/\s+at /);
  });

  it('EH2 the 500 writes one error record with the same reference, method, path and the error with its cause', async () => {
    const base = await startThrowingApp();

    const response = await send(base, 'GET', '/kaboom?x=1');

    const record = onlyErrorRecord();
    expect(record.reference).toBe(response.body?.reference);
    expect(record.method).toBe('GET');
    expect(record.path).toBe('/kaboom');
    const err = record.err as Record<string, unknown>;
    expect(err.type).toBe('KaboomError');
    expect(err.message).toBe('secret-internal-detail');
    expect(Array.isArray(err.stack) && err.stack.length).toBeGreaterThan(0);
    expect((err.stack as string[])[0]).toMatch(/^at /);
    expect(err.cause).toMatchObject({ type: 'Error', message: 'disk I/O error' });
    expect(((err.cause as Record<string, unknown>).stack as string[]).length).toBeGreaterThan(0);
  });

  it('EH3 two failures get two different references, each matching its record', async () => {
    const base = await listen(createApp({ logger }));
    closeLedgerDatabase();

    const first = await send(base, 'GET', '/transactions?month=2026-11');
    const second = await send(base, 'GET', '/accounts');

    expect(first.body?.reference).toMatch(UUID);
    expect(second.body?.reference).toMatch(UUID);
    expect(first.body?.reference).not.toBe(second.body?.reference);
    expect(errorRecords().map((entry) => entry.record.reference)).toEqual([
      first.body?.reference,
      second.body?.reference,
    ]);
    expect(errorRecords().map((entry) => entry.record.path)).toEqual([
      '/transactions',
      '/accounts',
    ]);
  });

  it('EH4 an unexpected error writes nothing through console', async () => {
    const spies = (['error', 'warn', 'log', 'info', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined)
    );
    const base = await listen(createApp({ logger }));
    closeLedgerDatabase();

    const response = await send(base, 'GET', '/transactions?month=2026-11');

    expect(response.status).toBe(500);
    expect(errorRecords()).toHaveLength(1);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('EH5 a failed insert logs its SQL text without the parameter values', async () => {
    const base = await startThrowingApp();

    const response = await send(base, 'POST', '/failed-query');

    expectGeneric500(response, '/failed-query');
    expect(response.text).not.toContain('Failed query');
    const record = onlyErrorRecord();
    const err = record.err as Record<string, unknown>;
    expect(err.type).toBe('DrizzleQueryError');
    expect(err.message).toBe(
      'Failed query: insert into "transaction_revision" ("amount", "description") values (?, ?)'
    );
    expect(err.cause).toMatchObject({
      type: 'SqliteError',
      message: 'disk I/O error',
      code: 'SQLITE_IOERR',
    });
    const logged = JSON.stringify(record);
    expect(logged).not.toContain('12345');
    expect(logged).not.toContain('Salary');
    expect(logged).not.toContain('params:');
  });

  it('EH6 the record holds no request body, header or query value', async () => {
    const base = await listen(createApp({ logger }));
    const category = await json(base, 'POST', '/categories', { name: 'Income' });
    const account = await json(base, 'POST', '/accounts', { name: 'Checking' });
    const raw = new DatabaseSync(dbPath);
    // The insert reaches the database and fails there, as a real write failure would.
    raw.exec(
      "CREATE TRIGGER fail_revision BEFORE INSERT ON transaction_revision BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END"
    );
    raw.close();

    const token = bearerFor('alice');
    const response = await send(base, 'POST', '/transactions?secret=q-123', {
      headers: {
        'content-type': 'application/json',
        // A valid token (the request must reach the database); its value must not be logged.
        authorization: token,
        cookie: 'cc_refresh=cookie-xyz',
      },
      body: JSON.stringify({
        date: '2026-11-05',
        description: 'Rent',
        categoryId: category.body?.id,
        accountId: account.body?.id,
        amount: '987.65',
        type: 'debit',
        recurrence: 'monthly',
        password: 'hunter2',
      }),
    });

    expect(response.status).toBe(500);
    const record = onlyErrorRecord();
    const logged = JSON.stringify(record);
    for (const secret of ['hunter2', '987.65', 'Rent', token.slice('Bearer '.length), 'cookie-xyz', 'q-123', 'alice']) {
      expect(logged).not.toContain(secret);
    }
    expect(record.path).toBe('/transactions');
    expect(record.err).toMatchObject({ type: 'SqliteError', message: 'disk I/O error' });
  });

  it('EH7 expected errors keep their status and body with no reference and no error record', async () => {
    const base = await listen(createApp({ logger }));
    await json(base, 'POST', '/categories', { name: 'Food' });

    const validation = await json(base, 'POST', '/categories', { name: '' });
    const notFound = await send(base, 'GET', '/categories/00000000-0000-4000-8000-000000000000');
    const conflict = await json(base, 'POST', '/categories', { name: 'Food' });
    const noUser = await fetch(`${base}/categories`);
    const noUserBody = (await noUser.json()) as Record<string, unknown>;

    expect(validation.status).toBe(400);
    expect(validation.body).toMatchObject({ type: 'ValidationError', detail: 'name is required' });
    expect(notFound.status).toBe(404);
    expect(notFound.body).toMatchObject({ type: 'NotFoundError' });
    expect(typeof notFound.body?.detail).toBe('string');
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ type: 'ConflictError' });
    expect(noUser.status).toBe(401);
    expect(noUserBody).toEqual({ type: 'UnauthorizedError', detail: 'Authentication required' });
    for (const body of [validation.body, notFound.body, conflict.body, noUserBody]) {
      expect(body).not.toHaveProperty('reference');
    }
    expect(errorRecords()).toHaveLength(0);
  });

  it('EH17 a failed query longer than 2000 characters logs its whole SQL text', async () => {
    const base = await startThrowingApp();

    await send(base, 'GET', '/long-query');

    const err = onlyErrorRecord().err as Record<string, unknown>;
    expect((err.message as string).length).toBeGreaterThan(2000);
    expect(err.message).toMatch(
      /^Failed query: select "column_0", .* "column_399" from "transaction_revision"$/
    );
    expect(JSON.stringify(err)).not.toContain('12345');
  });

  it('EH17 the cause chain is logged five levels deep and a looping cause ends', async () => {
    const base = await startThrowingApp();

    const deep = await send(base, 'GET', '/deep-cause');
    const looping = await send(base, 'GET', '/looping-cause');

    expect(deep.status).toBe(500);
    expect(looping.status).toBe(500);
    const [deepRecord, loopingRecord] = errorRecords().map((entry) => entry.record);
    const messages: string[] = [];
    let node = deepRecord?.err as Record<string, unknown> | undefined;
    while (node) {
      messages.push(node.message as string);
      node = node.cause as Record<string, unknown> | undefined;
    }
    expect(messages).toEqual(['level 0', 'level 1', 'level 2', 'level 3', 'level 4', 'level 5']);
    let depth = 0;
    node = loopingRecord?.err as Record<string, unknown> | undefined;
    while (node) {
      expect(node.message).toBe('loops');
      depth += 1;
      node = node.cause as Record<string, unknown> | undefined;
    }
    expect(depth).toBe(6);
  });

  it('EH18 a thrown non-Error value answers the generic 500 and logs only its kind', async () => {
    const base = await startThrowingApp();

    const response = await send(base, 'GET', '/thrown-string');

    expectGeneric500(response, '/thrown-string');
    expect(response.text).not.toContain('secret-string-value');
    const record = onlyErrorRecord();
    expect(record.reference).toBe(response.body?.reference);
    expect(record.err).toEqual({ type: 'string', message: 'non-Error value thrown', stack: [] });
    expect(JSON.stringify(record)).not.toMatch(/secret-string-value|987\.65/);
  });

  it('EH8 a DomainError reaching the final handler answers its status, class name and message', async () => {
    const base = await startThrowingApp();

    const response = await send(base, 'GET', '/domain');

    expect(response.status).toBe(418);
    expect(response.body).toEqual({
      type: 'about:blank',
      title: 'TeapotError',
      status: 418,
      detail: 'Category not found here',
      instance: '/domain',
    });
    expect(errorRecords()).toHaveLength(0);
  });

  for (const [label, body] of [
    ['\'{"name":\'', '{"name":'],
    ['with a trailing comma', '{"name": "x",}'],
  ] as const) {
    it(`EH9 malformed JSON ${label} answers 400 with no parser message`, async () => {
      const base = await listen(createApp({ logger }));

      const response = await send(base, 'POST', '/categories', {
        headers: { 'content-type': 'application/json' },
        body,
      });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'The request body is not valid JSON',
        instance: '/categories',
      });
      expect(response.text).not.toMatch(/SyntaxError|JSON at position|Unexpected|Expected/);
      expect(errorRecords()).toHaveLength(0);
    });
  }

  it('EH10 a 101kb body answers 413 and a 99kb body does not', async () => {
    const base = await listen(createApp({ logger }));
    const bodyOf = (kb: number) => {
      const shell = JSON.stringify({ name: 'Food', description: '' });
      return JSON.stringify({ name: 'Food', description: 'x'.repeat(kb * 1024 - shell.length) });
    };
    const headers = { 'content-type': 'application/json' };

    const large = await send(base, 'POST', '/categories', { headers, body: bodyOf(101) });
    const small = await send(base, 'POST', '/categories', { headers, body: bodyOf(99) });

    expect(large.status).toBe(413);
    expect(large.body).toEqual({
      type: 'about:blank',
      title: 'Payload Too Large',
      status: 413,
      detail: 'The request body is too large',
      instance: '/categories',
    });
    expect(small.status).not.toBe(413);
    expect(small.status).toBeLessThan(500);
    expect(small.body).not.toHaveProperty('reference');
    expect(errorRecords()).toHaveLength(0);
  });

  it('EH11 an unsupported charset answers 415 with a fixed client message', async () => {
    const base = await listen(createApp({ logger }));

    const response = await send(base, 'POST', '/categories', {
      headers: { 'content-type': 'application/json; charset=klingon' },
      body: '{"name":"Food"}',
    });

    expect(response.status).toBe(415);
    expect(response.body).toEqual({
      type: 'about:blank',
      title: 'Unsupported Media Type',
      status: 415,
      detail: 'The request could not be read',
      instance: '/categories',
    });
    expect(response.text).not.toContain('klingon');
    expect(errorRecords()).toHaveLength(0);
  });
});
