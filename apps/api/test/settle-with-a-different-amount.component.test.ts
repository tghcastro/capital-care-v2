import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeLedgerDatabase, migrateLedger } from '@capital-care/ledger';
import { createApp } from '../src/app.js';
import { bearerFor } from './support/auth.js';

// Component: the whole API app on a disposable database, through the PRD's electricity example:
// a monthly debit forecast at 60.00 from 2026-12-05, December settled at a different amount.
const ALICE = 'alice';
let dir: string;
let server: Server | undefined;
let base: string;
const savedDbPath = process.env.DB_PATH;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-settle-amount-'));
  process.env.DB_PATH = path.join(dir, 'test.db');
  migrateLedger(process.env.DB_PATH);

  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server?.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterEach(async () => {
  const running = server;
  if (running) await new Promise((resolve) => running.close(resolve));
  server = undefined;
  closeLedgerDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
  if (savedDbPath === undefined) Reflect.deleteProperty(process.env, 'DB_PATH');
  else process.env.DB_PATH = savedDbPath;
});

async function call(method: string, url: string, body?: unknown) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
      authorization: bearerFor(ALICE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

async function only(month: string): Promise<Record<string, unknown>> {
  const response = await call('GET', `/transactions?month=${month}`);
  expect(response.status).toBe(200);
  const occurrences = response.body?.occurrences as Record<string, unknown>[];
  expect(occurrences).toHaveLength(1);
  return occurrences[0] as Record<string, unknown>;
}

async function balance(month: string) {
  const response = await call('GET', `/transactions/balance?month=${month}`);
  expect(response.status).toBe(200);
  return response.body as {
    days: { date: string; balance: string }[];
    totals: { received: string; debits: string; net: string; finalBalance: string };
  };
}

const DECEMBER = '2026-12-05';
let electricity: string;

const settlement = () => `/transactions/${electricity}/occurrences/${DECEMBER}/settlement`;

beforeEach(async () => {
  const category = await call('POST', '/categories', { name: 'Utilities' });
  const account = await call('POST', '/accounts', { name: 'Checking Account' });
  const created = await call('POST', '/transactions', {
    date: DECEMBER,
    description: 'Electricity',
    categoryId: category.body?.id,
    accountId: account.body?.id,
    amount: '60.00',
    type: 'debit',
    recurrence: 'monthly',
  });
  expect(created.status).toBe(201);
  electricity = created.body?.id as string;
});

describe('Settle with a different amount', () => {
  it('SD9 December settled at 72.35 lists 72.35 and January keeps 60', async () => {
    const settled = await call('PUT', settlement(), { amount: '72.35' });
    expect(settled.status).toBe(200);

    expect(await only('2026-12')).toMatchObject({ date: DECEMBER, amount: '72.35', status: 'settled' });
    expect(await only('2027-01')).toMatchObject({ date: '2027-01-05', amount: '60', status: 'forecast' });
  });

  it('SD10 the balance uses 72.35 in December and carries it into January', async () => {
    expect((await call('PUT', settlement(), { amount: '72.35' })).status).toBe(200);

    const december = await balance('2026-12');
    expect(december.days).toEqual([{ date: DECEMBER, balance: '-72.35' }]);
    expect(december.totals).toEqual({ received: '0', debits: '72.35', net: '-72.35', finalBalance: '-72.35' });

    const january = await balance('2027-01');
    expect(january.days).toEqual([{ date: '2027-01-05', balance: '-132.35' }]);
    expect(january.totals).toMatchObject({ debits: '60', net: '-60', finalBalance: '-132.35' });
  });

  it('SD11 undoing the December settlement brings back 60 and its balance', async () => {
    const settled = await call('PUT', settlement(), { amount: '72.35' });
    expect(settled.status).toBe(200);
    // The settled occurrence is now its own one-off (AD-017): undo it through its own id.
    const oneOff = settled.body?.transactionId as string;
    expect((await call('DELETE', `/transactions/${oneOff}/occurrences/${DECEMBER}/settlement`)).status).toBe(200);

    expect(await only('2026-12')).toMatchObject({ amount: '60', status: 'forecast' });
    const december = await balance('2026-12');
    expect(december.days).toEqual([{ date: DECEMBER, balance: '-60' }]);
    expect(december.totals).toMatchObject({ debits: '60', finalBalance: '-60' });
    expect((await balance('2027-01')).totals.finalBalance).toBe('-120');
  });

  it.each(['0', '-1', '1.12345', '1234567890123'])(
    'SD12 rejects amount %s with 400 and keeps the forecast',
    async (amount) => {
      const response = await call('PUT', settlement(), { amount });
      expect(response.status).toBe(400);
      expect(await only('2026-12')).toMatchObject({ amount: '60', status: 'forecast' });
    },
  );

  it('SD12 accepts amount 999999999999.9999', async () => {
    const response = await call('PUT', settlement(), { amount: '999999999999.9999' });
    expect(response.status).toBe(200);
    expect(await only('2026-12')).toMatchObject({ amount: '999999999999.9999', status: 'settled' });
  });

  it.each([
    ['the JSON number 72.35', 72.35],
    ['"abc"', 'abc'],
    ['"72,35"', '72,35'],
  ])('SD14 rejects amount %s with 400 and keeps the forecast', async (_label, amount) => {
    const response = await call('PUT', settlement(), { amount });
    expect(response.status).toBe(400);
    expect(await only('2026-12')).toMatchObject({ amount: '60', status: 'forecast' });
  });

  it('SD13 a settlement with no amount uses the forecast amount', async () => {
    expect((await call('PUT', settlement(), {})).status).toBe(200);
    expect(await only('2026-12')).toMatchObject({ amount: '60', status: 'settled' });
  });
});
