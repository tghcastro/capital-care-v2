import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeLedgerDatabase, migrateLedger } from '@capital-care/ledger';
import { createApp } from '../src/app.js';
import { bearerFor } from './support/auth.js';

// Component: the whole API app on a disposable database, through the CAP-11 plan's examples
// (`.specs/features/transfers-between-accounts/plan.md`). Titles carry TR<n>, the check.
const ALICE = 'alice';
const SAME = 'source and destination accounts must be different';
let dir: string;
let server: Server | undefined;
let base: string;
const savedDbPath = process.env.DB_PATH;

type Json = Record<string, unknown>;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-transfers-'));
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

async function call(method: string, url: string, body?: unknown, as = ALICE) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
      authorization: bearerFor(as),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Json) : null };
}

let income: string;
let savings: string;
let leisure: string;
let bank: string;
let cash: string;

beforeEach(async () => {
  income = (await call('POST', '/categories', { name: 'Income' })).body?.id as string;
  savings = (await call('POST', '/categories', { name: 'Savings' })).body?.id as string;
  leisure = (await call('POST', '/categories', { name: 'Leisure' })).body?.id as string;
  bank = (await call('POST', '/accounts', { name: 'Bank' })).body?.id as string;
  cash = (await call('POST', '/accounts', { name: 'Cash' })).body?.id as string;
});

/** Posts a transfer Bank → Cash ("Cash for trip", Savings, 200.00 on 2027-03-10) with `fields` over it. */
async function transfer(fields: Json = {}): Promise<string> {
  const response = await call('POST', '/transactions', {
    kind: 'transfer',
    date: '2027-03-10',
    description: 'Cash for trip',
    categoryId: savings,
    accountId: bank,
    destinationAccountId: cash,
    amount: '200',
    ...fields,
  });
  expect(response.status).toBe(201);
  return response.body?.id as string;
}

/** The plan's March 2027 background: Salary and Restaurant, then the transfer. */
async function background(): Promise<string> {
  for (const entry of [
    { date: '2027-03-01', description: 'Salary', categoryId: income, accountId: bank, amount: '3000', type: 'receipt' },
    { date: '2027-03-20', description: 'Restaurant', categoryId: leisure, accountId: cash, amount: '500', type: 'debit' },
  ]) {
    expect((await call('POST', '/transactions', entry)).status).toBe(201);
  }
  return transfer();
}

async function month(m: string, query = ''): Promise<Json[]> {
  const response = await call('GET', `/transactions?month=${m}${query}`);
  expect(response.status).toBe(200);
  return response.body?.occurrences as Json[];
}

/** The sides of "Cash for trip" (or `description`) in `m`, source first. */
async function sides(m: string, description = 'Cash for trip', query = ''): Promise<Json[]> {
  return (await month(m, query)).filter((o) => o.description === description);
}

async function balance(m: string, query = '') {
  const response = await call('GET', `/transactions/balance?month=${m}${query}`);
  expect(response.status).toBe(200);
  return response.body as {
    days: { date: string; balance: string }[];
    totals: { received: string; debits: string; net: string; finalBalance: string } | null;
  };
}

const at = (id: string, date: string) => `/transactions/${id}/occurrences/${date}`;

describe('Transfers', () => {
  it('TR1 creating a transfer returns kind transfer with both accounts as one transaction', async () => {
    const created = await call('POST', '/transactions', {
      kind: 'transfer',
      date: '2027-03-10',
      description: 'Cash for trip',
      categoryId: savings,
      accountId: bank,
      destinationAccountId: cash,
      amount: '200',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ kind: 'transfer', accountId: bank, destinationAccountId: cash, amount: '200' });
    const listed = await month('2027-03');
    expect(new Set(listed.map((o) => o.transactionId))).toEqual(new Set([created.body?.id]));
  });

  it('TR2 the same account on create is refused', async () => {
    const response = await call('POST', '/transactions', {
      kind: 'transfer',
      date: '2027-03-10',
      description: 'Cash for trip',
      categoryId: savings,
      accountId: bank,
      destinationAccountId: bank,
      amount: '200',
    });
    expect(response.status).toBe(400);
    expect(response.body?.detail).toBe(SAME);
    expect(await month('2027-03')).toEqual([]);
  });

  it('TR2 editing a transfer to the same account is refused and leaves it unchanged', async () => {
    const id = await transfer();
    const response = await call('PATCH', at(id, '2027-03-10'), { destinationAccountId: bank });
    expect(response.status).toBe(400);
    expect(response.body?.detail).toBe(SAME);
    const [source, destination] = await sides('2027-03');
    expect(source).toMatchObject({ accountId: bank, destinationAccountId: cash });
    expect(destination).toMatchObject({ accountId: cash });
  });

  it('TR3 a transfer without destination or with a type, and an entry with a destination, are refused', async () => {
    const common = { date: '2027-03-10', description: 'X', categoryId: savings, accountId: bank, amount: '200' };
    for (const body of [
      { ...common, kind: 'transfer' },
      { ...common, kind: 'transfer', destinationAccountId: cash, type: 'debit' },
      { ...common, type: 'debit', destinationAccountId: cash },
    ]) {
      expect((await call('POST', '/transactions', body)).status).toBe(400);
    }
    expect(await month('2027-03')).toEqual([]);
  });

  it('TR4 a monthly transfer lists both sides every month', async () => {
    await transfer({ recurrence: 'monthly' });
    for (const m of ['2027-03', '2027-04', '2030-03']) {
      const listed = await sides(m);
      expect(listed.map((o) => [o.accountId, o.type])).toEqual([
        [bank, 'debit'],
        [cash, 'receipt'],
      ]);
    }
  });

  it('TR5 an instalment transfer lists both sides for ten months and none after', async () => {
    await transfer({ amount: '100', instalment: { number: 1, total: 10 } });
    const march = await sides('2027-03');
    expect(march.map((o) => [o.accountId, o.amount, o.instalment])).toEqual([
      [bank, '100', { number: 1, total: 10 }],
      [cash, '100', { number: 1, total: 10 }],
    ]);
    const december = await sides('2027-12');
    expect(december.map((o) => o.instalment)).toEqual([
      { number: 10, total: 10 },
      { number: 10, total: 10 },
    ]);
    expect(await sides('2028-01')).toEqual([]);
  });

  it('TR8 a transfer is listed as a source side and a destination side', async () => {
    const id = await background();
    const [source, destination] = await sides('2027-03');
    const shared = { transactionId: id, date: '2027-03-10', description: 'Cash for trip', categoryId: savings, amount: '200', status: 'forecast', kind: 'transfer' };
    expect(source).toMatchObject({ ...shared, type: 'debit', accountId: bank, transfer: { side: 'source', otherAccountId: cash } });
    expect(destination).toMatchObject({ ...shared, type: 'receipt', accountId: cash, transfer: { side: 'destination', otherAccountId: bank } });
  });

  it('TR9 a normal transaction is listed with kind entry and no transfer', async () => {
    await background();
    const [salary] = await sides('2027-03', 'Salary');
    expect(salary).toMatchObject({ kind: 'entry', destinationAccountId: null, transfer: null });
  });

  it('TR11 an account filter lists only its side and a category filter lists both', async () => {
    await background();
    const inBank = await sides('2027-03', 'Cash for trip', `&account=${bank}`);
    expect(inBank.map((o) => [o.accountId, o.transfer])).toEqual([[bank, { side: 'source', otherAccountId: cash }]]);
    const inSavings = await month('2027-03', `&category=${savings}`);
    expect(inSavings.map((o) => o.accountId)).toEqual([bank, cash]);
  });

  it('TR12 without filters the totals leave the transfer out', async () => {
    await background();
    expect(await balance('2027-03')).toEqual({
      days: [
        { date: '2027-03-01', balance: '3000' },
        { date: '2027-03-10', balance: '3000' },
        { date: '2027-03-20', balance: '2500' },
      ],
      totals: { received: '3000', debits: '500', net: '2500', finalBalance: '2500' },
    });
  });

  it('TR13 a one-account filter counts its side and carries it over', async () => {
    await background();
    expect((await balance('2027-03', `&account=${bank}`)).totals).toEqual({
      received: '3000',
      debits: '200',
      net: '2800',
      finalBalance: '2800',
    });
    expect((await balance('2027-03', `&account=${cash}`)).totals).toEqual({
      received: '200',
      debits: '500',
      net: '-300',
      finalBalance: '-300',
    });
    expect((await balance('2027-04', `&account=${cash}`)).totals?.finalBalance).toBe('-300');
  });

  it('TR14 selecting both accounts counts each side as its type', async () => {
    await background();
    expect((await balance('2027-03', `&account=${bank}&account=${cash}`)).totals).toEqual({
      received: '3200',
      debits: '700',
      net: '2500',
      finalBalance: '2500',
    });
  });

  it('TR15 a category filter starts at zero and hides the totals', async () => {
    await background();
    expect(await balance('2027-03', `&category=${savings}`)).toEqual({
      days: [{ date: '2027-03-10', balance: '0' }],
      totals: null,
    });
  });

  it('TR16 settling settles both sides, at the amount given', async () => {
    const id = await background();
    const settled = await call('PUT', `${at(id, '2027-03-10')}/settlement`, { amount: '180' });
    expect(settled.status).toBe(200);
    const listed = await sides('2027-03');
    expect(listed.map((o) => [o.accountId, o.status, o.amount])).toEqual([
      [bank, 'settled', '180'],
      [cash, 'settled', '180'],
    ]);
    expect((await balance('2027-03', `&account=${bank}`)).totals?.finalBalance).toBe('2820');
  });

  it('TR17 settling an occurrence of a transfer series keeps the one-off and the later piece as transfers', async () => {
    const id = await transfer({ recurrence: 'monthly' });
    expect((await call('PUT', `${at(id, '2027-04-10')}/settlement`, {})).status).toBe(200);
    const april = await sides('2027-04');
    expect(april.map((o) => [o.accountId, o.status, o.kind, o.type])).toEqual([
      [bank, 'settled', 'transfer', 'debit'],
      [cash, 'settled', 'transfer', 'receipt'],
    ]);
    const may = await sides('2027-05');
    expect(may.map((o) => [o.accountId, o.status, o.destinationAccountId])).toEqual([
      [bank, 'forecast', cash],
      [cash, 'forecast', cash],
    ]);
  });

  it('TR18 undoing a settlement returns both sides to forecast', async () => {
    const id = await background();
    await call('PUT', `${at(id, '2027-03-10')}/settlement`, { amount: '180' });
    expect((await call('DELETE', `${at(id, '2027-03-10')}/settlement`)).status).toBe(200);
    const listed = await sides('2027-03');
    expect(listed.map((o) => [o.status, o.amount])).toEqual([
      ['forecast', '200'],
      ['forecast', '200'],
    ]);
  });

  it('TR19 editing a one-off transfer changes both sides', async () => {
    const id = await transfer();
    const patched = await call('PATCH', at(id, '2027-03-10'), {
      description: 'Trip money',
      amount: '250',
      categoryId: leisure,
      accountId: cash,
      destinationAccountId: bank,
    });
    expect(patched.status).toBe(200);
    const listed = await sides('2027-03', 'Trip money');
    expect(listed.map((o) => [o.accountId, o.type, o.amount, o.categoryId])).toEqual([
      [cash, 'debit', '250', leisure],
      [bank, 'receipt', '250', leisure],
    ]);
  });

  it('TR19 editing an occurrence of a transfer series splits it and keeps both sides', async () => {
    const id = await transfer({ recurrence: 'monthly' });
    expect((await call('PATCH', at(id, '2027-04-10'), { amount: '300' })).status).toBe(200);
    expect((await sides('2027-03')).map((o) => [o.accountId, o.amount])).toEqual([
      [bank, '200'],
      [cash, '200'],
    ]);
    for (const m of ['2027-04', '2027-05']) {
      expect((await sides(m)).map((o) => [o.accountId, o.amount, o.kind])).toEqual([
        [bank, '300', 'transfer'],
        [cash, '300', 'transfer'],
      ]);
    }
  });

  it('TR19 moving an occurrence of a transfer series keeps both sides', async () => {
    const id = await transfer({ recurrence: 'monthly' });
    expect((await call('PATCH', at(id, '2027-04-10'), { date: '2027-04-15' })).status).toBe(200);
    for (const date of ['2027-04-15', '2027-05-15']) {
      const listed = (await sides(date.slice(0, 7))).filter((o) => o.date === date);
      expect(listed.map((o) => [o.accountId, o.type])).toEqual([
        [bank, 'debit'],
        [cash, 'receipt'],
      ]);
    }
  });

  it('TR20 ending a transfer series removes both sides from that date', async () => {
    const id = await transfer({ recurrence: 'monthly' });
    expect((await call('DELETE', at(id, '2027-05-10'))).status).toBe(204);
    expect(await sides('2027-03')).toHaveLength(2);
    expect(await sides('2027-04')).toHaveLength(2);
    expect(await sides('2027-05')).toEqual([]);
    expect(await sides('2027-06')).toEqual([]);
  });

  it('TR21 deleting a one-off transfer removes both sides', async () => {
    const id = await background();
    expect((await call('DELETE', at(id, '2027-03-10'))).status).toBe(204);
    expect(await sides('2027-03')).toEqual([]);
    expect((await balance('2027-03', `&account=${cash}`)).totals?.finalBalance).toBe('-500');
  });

  it('TR25 deleting the destination account keeps both sides', async () => {
    await background();
    expect((await call('DELETE', `/accounts/${cash}`)).status).toBe(204);
    const [source, destination] = await sides('2027-03');
    expect(source).toMatchObject({ accountId: bank, transfer: { side: 'source', otherAccountId: null } });
    expect(destination).toMatchObject({ accountId: null, transfer: { side: 'destination', otherAccountId: bank } });
    expect((await balance('2027-03', `&account=${bank}`)).totals?.finalBalance).toBe('2800');
  });

  it('TR25 deleting the source account keeps both sides', async () => {
    await background();
    expect((await call('DELETE', `/accounts/${bank}`)).status).toBe(204);
    const [source, destination] = await sides('2027-03');
    expect(source).toMatchObject({ accountId: null, transfer: { side: 'source', otherAccountId: cash } });
    expect(destination).toMatchObject({ accountId: cash, transfer: { side: 'destination', otherAccountId: null } });
    expect((await balance('2027-03', `&account=${cash}`)).totals?.finalBalance).toBe('-300');
  });

  it('TR27 deleting the category keeps both sides with no category', async () => {
    await background();
    expect((await call('DELETE', `/categories/${savings}`)).status).toBe(204);
    const listed = await sides('2027-03');
    expect(listed.map((o) => o.categoryId)).toEqual([null, null]);
  });

  it('TR30 editing refuses a type on a transfer and a destination on an entry', async () => {
    const id = await background();
    const salary = (await sides('2027-03', 'Salary'))[0] as Json;
    const onTransfer = await call('PATCH', at(id, '2027-03-10'), { type: 'receipt' });
    expect(onTransfer.status).toBe(400);
    expect(onTransfer.body?.detail).toBe('type must not be sent for a transfer');
    const onEntry = await call('PATCH', at(salary.transactionId as string, '2027-03-01'), {
      destinationAccountId: cash,
    });
    expect(onEntry.status).toBe(400);
    expect(onEntry.body?.detail).toBe('destinationAccountId is only for a transfer');
    expect((await sides('2027-03')).map((o) => [o.accountId, o.type])).toEqual([
      [bank, 'debit'],
      [cash, 'receipt'],
    ]);
    expect(await sides('2027-03', 'Salary')).toEqual([salary]);
  });

  it('TR31 a destination account that is unknown or of another user is refused', async () => {
    const bobs = (await call('POST', '/accounts', { name: 'Bob savings' }, 'bob')).body?.id as string;
    const common = { kind: 'transfer', date: '2027-03-10', description: 'X', categoryId: savings, accountId: bank, amount: '200' };
    for (const destinationAccountId of [bobs, 'nope']) {
      const response = await call('POST', '/transactions', { ...common, destinationAccountId });
      expect(response.status).toBe(400);
      expect(response.body?.detail).toBe('destinationAccountId must be an existing one of yours');
    }
    expect(await month('2027-03')).toEqual([]);
    const id = await transfer();
    const patched = await call('PATCH', at(id, '2027-03-10'), { destinationAccountId: bobs });
    expect(patched.status).toBe(400);
    expect(patched.body?.detail).toBe('destinationAccountId must be an existing one of yours');
    expect((await sides('2027-03')).map((o) => o.accountId)).toEqual([bank, cash]);
  });
});
