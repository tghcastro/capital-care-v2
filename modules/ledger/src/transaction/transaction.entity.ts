import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { accountTable } from '../account/account.entity.js';
import { categoryTable } from '../category/category.entity.js';

// Calendar dates are `YYYY-MM-DD` text, not instants (AD-001).
export const transactionTable = sqliteTable(
  'transaction',
  {
    id: text('id').primaryKey(),
    userId: text('userId').notNull(),
    // A transfer is one transaction listed as two sides: a debit in `accountId` (the source) and a
    // receipt in `destinationAccountId`.
    kind: text('kind', { enum: ['entry', 'transfer'] }).notNull().default('entry'),
    startDate: text('startDate').notNull(),
    frequency: text('frequency', { enum: ['daily', 'weekly', 'monthly', 'annually'] }),
    instalmentStartNumber: integer('instalmentStartNumber'),
    instalmentTotal: integer('instalmentTotal'),
    // Exclusive: occurrences from this date on were removed.
    stopDate: text('stopDate'),
    // Inclusive: occurrences before it belong to an earlier piece of a split series (AD-017).
    fromDate: text('fromDate'),
    notes: text('notes'),
    // The instalment label of a one-off settled out of an instalment series.
    formerInstalmentNumber: integer('formerInstalmentNumber'),
    formerInstalmentTotal: integer('formerInstalmentTotal'),
    createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updatedAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => ({
    userIdx: index('transaction_userId_idx').on(table.userId),
  }),
);

// The values in force from `effectiveFrom` until the next revision.
export const transactionRevisionTable = sqliteTable(
  'transaction_revision',
  {
    transactionId: text('transactionId')
      .notNull()
      .references(() => transactionTable.id, { onDelete: 'cascade' }),
    effectiveFrom: text('effectiveFrom').notNull(),
    description: text('description').notNull(),
    categoryId: text('categoryId').references(() => categoryTable.id, { onDelete: 'set null' }),
    accountId: text('accountId').references(() => accountTable.id, { onDelete: 'set null' }),
    destinationAccountId: text('destinationAccountId').references(() => accountTable.id, {
      onDelete: 'set null',
    }),
    type: text('type', { enum: ['receipt', 'debit'] }).notNull(),
    amount: text('amount').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.transactionId, table.effectiveFrom] }),
  }),
);

// One row per occurrence the owner settled; the values are a snapshot of that occurrence.
export const transactionSettlementTable = sqliteTable(
  'transaction_settlement',
  {
    transactionId: text('transactionId')
      .notNull()
      .references(() => transactionTable.id, { onDelete: 'cascade' }),
    occurrenceDate: text('occurrenceDate').notNull(),
    description: text('description').notNull(),
    categoryId: text('categoryId').references(() => categoryTable.id, { onDelete: 'set null' }),
    accountId: text('accountId').references(() => accountTable.id, { onDelete: 'set null' }),
    destinationAccountId: text('destinationAccountId').references(() => accountTable.id, {
      onDelete: 'set null',
    }),
    type: text('type', { enum: ['receipt', 'debit'] }).notNull(),
    amount: text('amount').notNull(),
    settledAt: integer('settledAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.transactionId, table.occurrenceDate] }),
  }),
);
