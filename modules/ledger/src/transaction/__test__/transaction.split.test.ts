import { describe, expect, it } from 'vitest';
import type { Account } from '../../account/account.types.js';
import type { Category } from '../../category/category.types.js';
import { NotFoundError } from '../../shared/errors.js';
import type { CreateTransactionInput } from '../transaction.dto.js';
import {
  createTransactionSchema,
  notesSchema,
  updateTransactionSchema,
} from '../transaction.dto.js';
import { TransactionService } from '../transaction.service.js';
import { InMemoryTransactionRepository } from './mocks/transaction.repository.mock.js';

// Unit: the CAP-9 rules in TransactionService over the in-memory repository (AD-017, AD-018,
// AD-019), and the notes rule in the request schema. Titles carry TD<n>, the check they prove.
const ALICE = 'alice';

function setup() {
  const repository = new InMemoryTransactionRepository();
  const service = new TransactionService(
    repository,
    {
      getAccount(id: string, userId: string): Account {
        if (userId !== ALICE) throw new NotFoundError('Account not found');
        return { id, userId, name: id, createdAt: new Date(), updatedAt: new Date() };
      },
    },
    {
      getCategory(id: string, userId: string): Category {
        if (userId !== ALICE) throw new NotFoundError('Category not found');
        return {
          id,
          userId,
          parentId: null,
          name: id,
          description: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      descendantIds: (_userId: string, ids: readonly string[]) => [...ids],
    }
  );
  return { repository, service };
}

type Service = ReturnType<typeof setup>['service'];

function create(service: Service, overrides: Partial<CreateTransactionInput> = {}) {
  return service.createTransaction(ALICE, {
    date: '2026-11-05',
    description: 'Condo fees',
    categoryId: 'cat-1',
    accountId: 'acc-1',
    amount: '450',
    type: 'debit',
    recurrence: 'monthly',
    ...overrides,
  });
}

function on(service: Service, date: string) {
  const found = service.listMonth(ALICE, date.slice(0, 7)).filter((o) => o.date === date);
  expect(found).toHaveLength(1);
  return found[0] as NonNullable<(typeof found)[number]>;
}

const sofa = (service: Service) =>
  create(service, {
    date: '2027-01-10',
    description: 'Sofa',
    amount: '300',
    recurrence: undefined,
    instalment: { number: 1, total: 12 },
  });
const solar = (service: Service) =>
  create(service, {
    date: '2026-11-15',
    description: 'Solar panels',
    amount: '20',
    recurrence: undefined,
    instalment: { number: 10, total: 100 },
  });

describe('Transaction details', () => {
  it('TD8 the later piece keeps a change planned after the settled occurrence', () => {
    const { service, repository } = setup();
    const { id } = create(service);
    // A change planned inside the same piece, as data written before CAP-9 holds it.
    repository.revisions.push({
      transactionId: id,
      effectiveFrom: '2027-03-05',
      description: 'Condo fees',
      categoryId: 'cat-1',
      accountId: 'acc-1',
      destinationAccountId: null,
      type: 'debit',
      amount: '500',
    });

    service.settle(ALICE, id, '2027-01-05', {});

    const later = on(service, '2027-02-05');
    expect(later).toMatchObject({ amount: '450', series: true });
    expect(on(service, '2027-03-05')).toMatchObject({
      amount: '500',
      transactionId: later.transactionId,
    });
    expect(on(service, '2026-12-05')).toMatchObject({ amount: '450', transactionId: id });
  });

  it('settling in the middle creates a one-off and a later piece with the same anchor and notes', () => {
    const { service, repository } = setup();
    const { id } = create(service, { date: '2027-01-31', notes: 'Unit 302' });

    const settled = service.settle(ALICE, id, '2027-02-28', { amount: '460' });

    expect(settled).toMatchObject({
      status: 'settled',
      series: false,
      totals: null,
      amount: '460',
      notes: 'Unit 302',
    });
    const one = repository.definitions.get(settled.transactionId);
    expect(one).toMatchObject({ recurrence: null, startDate: '2027-02-28' });
    const later = on(service, '2027-03-31');
    expect(repository.definitions.get(later.transactionId)).toMatchObject({
      startDate: '2027-01-31',
      fromDate: '2027-03-31',
      notes: 'Unit 302',
    });
    expect(repository.definitions.get(id)).toMatchObject({ stopDate: '2027-02-28' });
  });

  it('settling the first and the last occurrence leaves no empty piece', () => {
    const { service, repository } = setup();
    const { id } = sofa(service);

    service.settle(ALICE, id, '2027-01-10', {});
    expect(repository.definitions.has(id)).toBe(false);
    const piece = on(service, '2027-02-10').transactionId;
    service.settle(ALICE, piece, '2027-12-10', {});

    const pieces = [...repository.definitions.values()].filter((d) => d.instalment !== null);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toMatchObject({ fromDate: '2027-02-10', stopDate: '2027-12-10' });
  });

  it('a value sent unchanged neither changes nor splits the series', () => {
    const { service } = setup();
    const { id } = create(service);

    service.editOccurrence(ALICE, id, '2027-01-05', { amount: '450', description: 'Condo fees' });
    service.editOccurrence(ALICE, id, '2027-02-05', { notes: 'Unit 302' });

    expect(on(service, '2027-02-05').transactionId).toBe(id);
    expect(on(service, '2026-11-05')).toMatchObject({ notes: 'Unit 302', transactionId: id });
  });

  it('a change from a later occurrence starts a piece with only the new values', () => {
    const { service, repository } = setup();
    const { id } = solar(service);

    const changed = service.editOccurrence(ALICE, id, '2027-06-15', { amount: '25' });

    expect(changed.transactionId).not.toBe(id);
    expect(repository.definitions.get(changed.transactionId)).toMatchObject({
      fromDate: '2027-06-15',
      startDate: '2026-11-15',
    });
    expect(
      repository.revisions.filter((r) => r.transactionId === changed.transactionId)
    ).toHaveLength(1);
    expect(on(service, '2027-05-15')).toMatchObject({ amount: '20', transactionId: id });
  });

  it('totals use the piece amount and its last remaining instalment', () => {
    const { service } = setup();
    const { id } = solar(service);
    expect(on(service, '2027-06-15').totals).toEqual({
      upToThis: '340',
      total: '2000',
      left: '1660',
    });

    service.stopFrom(ALICE, id, '2027-07-15');
    expect(on(service, '2027-06-15').totals).toEqual({ upToThis: '340', total: '340', left: '0' });
    expect(on(service, '2026-11-15').totals).toEqual({
      upToThis: '200',
      total: '340',
      left: '140',
    });
  });

  it('ending a piece from its first occurrence removes only that piece', () => {
    const { service } = setup();
    const { id } = sofa(service);
    service.settle(ALICE, id, '2027-10-10', {});
    const later = on(service, '2027-11-10').transactionId;

    service.stopFrom(ALICE, later, '2027-11-10');

    expect(service.listMonth(ALICE, '2027-11')).toEqual([]);
    expect(on(service, '2027-09-10')).toMatchObject({
      transactionId: id,
      instalment: { number: 9, total: 12 },
    });
    expect(on(service, '2027-10-10')).toMatchObject({ status: 'settled' });
  });
});

describe('Transaction details notes schema', () => {
  it('keeps notes exactly, counts characters and maps blank to null', () => {
    expect(notesSchema.parse('Line one\nLine two ')).toBe('Line one\nLine two ');
    expect(notesSchema.parse('a'.repeat(2000))).toBe('a'.repeat(2000));
    expect(notesSchema.parse('😀'.repeat(2000))).toBe('😀'.repeat(2000));
    expect(notesSchema.parse('')).toBeNull();
    expect(notesSchema.parse(' \n ')).toBeNull();
    expect(notesSchema.safeParse('a'.repeat(2001)).error?.issues[0]?.message).toBe(
      'notes must not exceed 2000 characters'
    );
    expect(notesSchema.safeParse(5).error?.issues[0]?.message).toBe('notes must be a string');
  });

  it('is optional on create and accepted alone on update', () => {
    const base = {
      date: '2026-11-05',
      description: 'Gym',
      categoryId: 'c',
      accountId: 'a',
      amount: '50',
      type: 'debit',
    };
    expect(createTransactionSchema.parse(base).notes).toBeUndefined();
    expect(createTransactionSchema.parse({ ...base, notes: 'x' }).notes).toBe('x');
    expect(updateTransactionSchema.parse({ notes: 'x' })).toEqual({ notes: 'x' });
    expect(updateTransactionSchema.parse({ notes: '' })).toEqual({ notes: null });
  });
});
