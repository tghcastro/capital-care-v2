import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeLedgerDatabase, migrateLedger } from '@capital-care/ledger';
import { createApp } from '../src/app.js';

// Component: the whole API app on a disposable database, through the CAP-9 plan's examples
// (`.specs/features/transaction-details-edit-and-delete/plan.md`). Titles carry TD<n>, the check.
const ALICE = 'alice';
let dir: string;
let server: Server | undefined;
let base: string;
const savedDbPath = process.env.DB_PATH;

type Json = Record<string, unknown>;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-details-'));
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
      'x-user-id': ALICE,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Json) : null };
}

let category: string;
let health: string;
let account: string;

beforeEach(async () => {
  category = (await call('POST', '/categories', { name: 'Home' })).body?.id as string;
  health = (await call('POST', '/categories', { name: 'Health' })).body?.id as string;
  account = (await call('POST', '/accounts', { name: 'Checking Account' })).body?.id as string;
});

async function create(fields: Json): Promise<string> {
  const response = await call('POST', '/transactions', {
    categoryId: category,
    accountId: account,
    type: 'debit',
    ...fields,
  });
  expect(response.status).toBe(201);
  return response.body?.id as string;
}

const sofa = () =>
  create({
    date: '2027-01-10',
    description: 'Sofa',
    amount: '300',
    instalment: { number: 1, total: 12 },
  });
const solar = (notes?: string) =>
  create({
    date: '2026-11-15',
    description: 'Solar panels',
    amount: '20',
    instalment: { number: 10, total: 100 },
    ...(notes === undefined ? {} : { notes }),
  });
const condo = (notes?: string) =>
  create({
    date: '2026-11-05',
    description: 'Condo fees',
    amount: '450',
    recurrence: 'monthly',
    ...(notes === undefined ? {} : { notes }),
  });

async function month(m: string): Promise<Json[]> {
  const response = await call('GET', `/transactions?month=${m}`);
  expect(response.status).toBe(200);
  return response.body?.occurrences as Json[];
}

/** The occurrence on `date` (the only one listed that day). */
async function on(date: string): Promise<Json> {
  const found = (await month(date.slice(0, 7))).filter((o) => o.date === date);
  expect(found).toHaveLength(1);
  return found[0] as Json;
}

async function idOn(date: string): Promise<string> {
  return (await on(date)).transactionId as string;
}

async function settle(date: string, body: Json = {}) {
  const response = await call(
    'PUT',
    `/transactions/${await idOn(date)}/occurrences/${date}/settlement`,
    body
  );
  expect(response.status).toBe(200);
  return response.body as Json;
}

async function edit(date: string, body: Json) {
  return call('PATCH', `/transactions/${await idOn(date)}/occurrences/${date}`, body);
}

async function totals(date: string) {
  const { totals: t } = await on(date);
  return t === null ? null : [(t as Json).upToThis, (t as Json).total, (t as Json).left];
}

describe('Transaction details', () => {
  // S1 - settling an occurrence of a series splits it out as a one-off
  it('TD1 settling an occurrence of a series returns a settled one-off with its own id', async () => {
    const id = await sofa();
    const settled = await settle('2027-10-10');
    expect(settled).toMatchObject({
      status: 'settled',
      series: false,
      totals: null,
      date: '2027-10-10',
      amount: '300',
      description: 'Sofa',
    });
    expect(settled.transactionId).not.toBe(id);
  });

  it('TD1 settling with an amount keeps the amount given', async () => {
    await sofa();
    expect(await settle('2027-10-10', { amount: '310' })).toMatchObject({
      status: 'settled',
      amount: '310',
    });
  });

  it('TD2 settling in the middle leaves an earlier and a later series with the same dates and numbers', async () => {
    await sofa();
    await settle('2027-10-10');
    const earlier = await Promise.all(['2027-07-10', '2027-08-10', '2027-09-10'].map(idOn));
    const later = await Promise.all(['2027-11-10', '2027-12-10'].map(idOn));
    expect(new Set(earlier).size).toBe(1);
    expect(new Set(later).size).toBe(1);
    expect(earlier[0]).not.toBe(later[0]);
    expect(await on('2027-11-10')).toMatchObject({
      instalment: { number: 11, total: 12 },
      series: true,
      amount: '300',
    });
    expect(await on('2027-09-10')).toMatchObject({
      instalment: { number: 9, total: 12 },
      series: true,
    });
  });

  it('TD2 the later piece keeps the month-end anchor', async () => {
    await create({
      date: '2027-01-31',
      description: 'Rent',
      amount: '1000',
      recurrence: 'monthly',
    });
    await settle('2027-02-28');
    expect((await month('2027-03')).map((o) => o.date)).toEqual(['2027-03-31']);
  });

  it('TD3 settling the first occurrence leaves no earlier piece', async () => {
    await condo();
    await settle('2026-11-05');
    expect((await month('2026-11')).map((o) => [o.date, o.status, o.series])).toEqual([
      ['2026-11-05', 'settled', false],
    ]);
    expect(await on('2026-12-05')).toMatchObject({ status: 'forecast', series: true });
  });

  it('TD3 settling the last instalment leaves no later piece', async () => {
    await sofa();
    await settle('2027-12-10');
    expect(await month('2028-01')).toEqual([]);
    expect(await on('2027-11-10')).toMatchObject({
      series: true,
      instalment: { number: 11, total: 12 },
    });
  });

  it('TD4 the later piece of a series with no end has no end', async () => {
    await create({
      date: '2026-11-05',
      description: 'Cleaning service',
      amount: '80',
      recurrence: 'weekly',
    });
    await settle('2026-11-12');
    expect(await on('2026-11-19')).toMatchObject({ status: 'forecast', series: true });
    expect(await on('2027-11-04')).toMatchObject({ status: 'forecast', series: true });
  });

  it('TD5 the one-off keeps the instalment label', async () => {
    await sofa();
    expect(await settle('2027-10-10')).toMatchObject({
      instalment: { number: 10, total: 12 },
      series: false,
    });
  });

  it('TD6 undoing the settlement leaves a forecast one-off and the pieces apart', async () => {
    await sofa();
    const settled = await settle('2027-10-10');
    const undone = await call(
      'DELETE',
      `/transactions/${settled.transactionId as string}/occurrences/2027-10-10/settlement`
    );
    expect(undone.status).toBe(200);
    expect(undone.body).toMatchObject({
      status: 'forecast',
      series: false,
      transactionId: settled.transactionId,
    });
    expect(await idOn('2027-09-10')).not.toBe(await idOn('2027-11-10'));
    expect(await idOn('2027-10-10')).toBe(settled.transactionId);
  });

  it('TD7 settling at the forecast amount keeps every balance', async () => {
    await sofa();
    const balances = async () =>
      Promise.all(
        ['2027-10', '2027-12'].map(
          async (m) => (await call('GET', `/transactions/balance?month=${m}`)).body
        )
      );
    const before = await balances();
    await settle('2027-10-10');
    expect(await balances()).toEqual(before);
  });

  it('TD8 the later piece keeps a change planned after the settled occurrence', async () => {
    await condo();
    expect((await edit('2027-03-05', { amount: '500' })).status).toBe(200);

    await settle('2027-01-05');
    expect(await on('2027-02-05')).toMatchObject({ amount: '450' });
    expect(await on('2027-03-05')).toMatchObject({ amount: '500' });
  });

  // S2 - changing a transaction
  it('TD9 changing only the notes reaches every occurrence without a split', async () => {
    const id = await condo('Unit 302');
    const response = await edit('2027-01-05', { notes: 'Unit 302, block B' });
    expect(response.status).toBe(200);
    for (const date of ['2026-11-05', '2027-01-05', '2027-04-05']) {
      expect(await on(date)).toMatchObject({ notes: 'Unit 302, block B', transactionId: id });
    }
  });

  it('TD10 changing a later forecast occurrence splits the series from it', async () => {
    const id = await solar();
    const response = await edit('2027-06-15', { amount: '25' });
    expect(response.status).toBe(200);
    expect(await on('2027-05-15')).toMatchObject({ amount: '20', transactionId: id });
    const changed = await on('2027-06-15');
    expect(changed).toMatchObject({ amount: '25', instalment: { number: 17, total: 100 } });
    expect(changed.transactionId).not.toBe(id);
    expect(await on('2034-05-15')).toMatchObject({
      amount: '25',
      instalment: { number: 100, total: 100 },
      transactionId: changed.transactionId,
    });
  });

  it('TD11 changing the first occurrence changes the whole series', async () => {
    const id = await condo();
    expect((await edit('2026-11-05', { amount: '430' })).status).toBe(200);
    expect(await on('2027-05-05')).toMatchObject({ amount: '430', transactionId: id });
  });

  it('TD12 a change in the earlier piece does not reach the later piece', async () => {
    await sofa();
    await settle('2027-10-10');
    expect((await edit('2027-08-10', { amount: '320' })).status).toBe(200);
    expect(await on('2027-09-10')).toMatchObject({ amount: '320' });
    expect(await on('2027-11-10')).toMatchObject({ amount: '300' });
  });

  it('TD13 notes changed with another field go to the new piece only', async () => {
    await solar('Installer: SunCo');
    expect((await edit('2027-06-15', { amount: '25', notes: 'New rate' })).status).toBe(200);
    expect(await on('2027-06-15')).toMatchObject({ notes: 'New rate' });
    expect(await on('2027-05-15')).toMatchObject({ notes: 'Installer: SunCo' });
  });

  it('TD14 a settled one-off stays settled after a change', async () => {
    await create({ date: '2026-11-10', description: 'New office chair', amount: '229' });
    await settle('2026-11-10');
    const response = await edit('2026-11-10', { categoryId: health });
    expect(response.status).toBe(200);
    expect(await on('2026-11-10')).toMatchObject({
      status: 'settled',
      categoryId: health,
      amount: '229',
    });
  });

  it('TD15 moving a forecast occurrence keeps notes, numbers and totals', async () => {
    await solar('Installer: SunCo');
    expect((await edit('2027-06-15', { date: '2027-06-20' })).status).toBe(200);
    expect(await on('2027-06-20')).toMatchObject({
      instalment: { number: 17, total: 100 },
      notes: 'Installer: SunCo',
    });
    expect(await totals('2027-06-20')).toEqual(['340', '2000', '1660']);
    expect(await totals('2026-12-15')).toEqual(['220', '320', '100']);
  });

  // S3 - totals
  it('TD16 totals follow the occurrence shown', async () => {
    await solar();
    expect(await totals('2026-11-15')).toEqual(['200', '2000', '1800']);
    expect(await totals('2027-06-15')).toEqual(['340', '2000', '1660']);
    expect(await totals('2034-05-15')).toEqual(['2000', '2000', '0']);
  });

  it('TD16 settlements do not change the totals', async () => {
    await solar();
    for (const m of ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']) {
      await settle(`${m}-15`);
    }
    expect(await totals('2027-06-15')).toEqual(['340', '2000', '1660']);
  });

  it('TD17 after a change each piece has its own totals', async () => {
    await solar();
    await edit('2027-06-15', { amount: '25' });
    expect(await totals('2026-12-15')).toEqual(['220', '320', '100']);
    expect(await totals('2027-05-15')).toEqual(['320', '320', '0']);
    expect(await totals('2027-06-15')).toEqual(['425', '2500', '2075']);
  });

  it('TD18 after settlements each piece has its own last instalment', async () => {
    await sofa();
    for (const m of ['01', '02', '03', '04', '05', '06', '10']) await settle(`2027-${m}-10`);
    expect(await totals('2027-07-10')).toEqual(['2100', '2700', '600']);
    expect(await totals('2027-11-10')).toEqual(['3300', '3600', '300']);
  });

  it('TD19 an ended series counts up to its last remaining instalment', async () => {
    await sofa();
    for (const m of ['01', '02', '03', '04', '05', '06']) await settle(`2027-${m}-10`);
    expect(
      (await call('DELETE', `/transactions/${await idOn('2027-09-10')}/occurrences/2027-09-10`))
        .status
    ).toBe(204);
    expect(await totals('2027-07-10')).toEqual(['2100', '2400', '300']);
    expect(await on('2027-07-10')).toMatchObject({ instalment: { number: 7, total: 12 } });
  });

  it('TD20 one-offs, former occurrences and open series have no totals', async () => {
    await create({ date: '2026-11-20', description: 'Dentist', amount: '150' });
    await condo();
    await sofa();
    await settle('2027-10-10');
    expect(await totals('2026-11-20')).toBeNull();
    expect(await totals('2027-10-10')).toBeNull();
    expect(await totals('2026-12-05')).toBeNull();
  });

  // S4 - notes
  it('TD21 notes come back exactly as entered', async () => {
    const notes = 'Bought at the outlet store.\nWarranty until 2028-11-10.';
    const response = await call('POST', '/transactions', {
      date: '2027-01-10',
      description: 'Sofa',
      amount: '300',
      type: 'debit',
      categoryId: category,
      accountId: account,
      instalment: { number: 1, total: 12 },
      notes,
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ notes });
    for (const date of ['2027-01-10', '2027-06-10', '2027-12-10'])
      expect(await on(date)).toMatchObject({ notes });
  });

  it('TD21 no notes returns null', async () => {
    await create({ date: '2026-11-20', description: 'Dentist', amount: '150' });
    expect(await on('2026-11-20')).toMatchObject({ notes: null });
  });

  it('TD22 accepts notes of 2000 characters', async () => {
    const notes = 'a'.repeat(2000);
    await create({ date: '2026-11-20', description: 'Dentist', amount: '150', notes });
    expect(await on('2026-11-20')).toMatchObject({ notes });
    expect((await edit('2026-11-20', { notes: 'b'.repeat(2000) })).status).toBe(200);
  });

  it('TD22 rejects notes of 2001 characters', async () => {
    const created = await call('POST', '/transactions', {
      date: '2026-11-20',
      description: 'Dentist',
      amount: '150',
      type: 'debit',
      categoryId: category,
      accountId: account,
      notes: 'a'.repeat(2001),
    });
    expect(created.status).toBe(400);
    expect(created.body?.detail).toBe('notes must not exceed 2000 characters');
    await create({ date: '2026-11-20', description: 'Dentist', amount: '150' });
    const patched = await edit('2026-11-20', { notes: 'a'.repeat(2001) });
    expect(patched.status).toBe(400);
    expect(patched.body?.detail).toBe('notes must not exceed 2000 characters');
  });

  it('TD22 accepts notes of 2000 emoji', async () => {
    const notes = '😀'.repeat(2000);
    await create({ date: '2026-11-20', description: 'Dentist', amount: '150', notes });
    expect(await on('2026-11-20')).toMatchObject({ notes });
  });

  it('TD23 rejects notes that are not a string', async () => {
    const created = await call('POST', '/transactions', {
      date: '2026-11-20',
      description: 'Dentist',
      amount: '150',
      type: 'debit',
      categoryId: category,
      accountId: account,
      notes: 5,
    });
    expect(created.status).toBe(400);
    expect(created.body?.detail).toBe('notes must be a string');
    await create({ date: '2026-11-20', description: 'Dentist', amount: '150' });
    const patched = await edit('2026-11-20', { notes: 5 });
    expect(patched.status).toBe(400);
    expect(patched.body?.detail).toBe('notes must be a string');
  });

  it('TD24 empty or blank notes are stored as no notes', async () => {
    await condo('Unit 302');
    expect((await edit('2027-01-05', { notes: '' })).status).toBe(200);
    for (const date of ['2026-11-05', '2027-03-05'])
      expect(await on(date)).toMatchObject({ notes: null });
    await edit('2027-01-05', { notes: 'Unit 302' });
    expect((await edit('2027-01-05', { notes: '   ' })).status).toBe(200);
    expect(await on('2026-12-05')).toMatchObject({ notes: null });
  });

  it('TD25 each piece keeps its own copy of the notes', async () => {
    await create({
      date: '2026-11-05',
      description: 'Gym',
      amount: '50',
      recurrence: 'monthly',
      notes: 'Plan: basic',
    });
    await settle('2026-11-05');
    await edit('2026-12-05', { notes: 'Plan: premium' });
    expect(await on('2026-11-05')).toMatchObject({ notes: 'Plan: basic' });
    expect(await on('2026-12-05')).toMatchObject({ notes: 'Plan: premium' });
    expect(await on('2027-01-05')).toMatchObject({ notes: 'Plan: premium' });
  });

  // S5 - deleting and ending
  it('TD26 deleting a one-off removes it', async () => {
    await create({ date: '2026-11-10', description: 'New office chair', amount: '229' });
    await settle('2026-11-10');
    const settledDelete = await call(
      'DELETE',
      `/transactions/${await idOn('2026-11-10')}/occurrences/2026-11-10`
    );
    expect(settledDelete.status).toBe(204);
    expect(await month('2026-11')).toEqual([]);

    await create({ date: '2026-11-20', description: 'Dentist', amount: '150' });
    expect(
      (await call('DELETE', `/transactions/${await idOn('2026-11-20')}/occurrences/2026-11-20`))
        .status
    ).toBe(204);
    expect(await month('2026-11')).toEqual([]);
  });

  it('TD27 ending a series removes its own piece from the date and keeps the rest', async () => {
    await sofa();
    await settle('2027-10-10');
    const ended = await call(
      'DELETE',
      `/transactions/${await idOn('2027-09-10')}/occurrences/2027-09-10`
    );
    expect(ended.status).toBe(204);
    expect(await month('2027-09')).toEqual([]);
    expect(await on('2027-10-10')).toMatchObject({ status: 'settled', description: 'Sofa' });
    expect(await on('2027-11-10')).toMatchObject({ instalment: { number: 11, total: 12 } });
    expect(await on('2027-12-10')).toMatchObject({ instalment: { number: 12, total: 12 } });
    expect(await on('2027-07-10')).toMatchObject({ instalment: { number: 7, total: 12 } });
  });
});
