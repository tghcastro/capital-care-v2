import { and, asc, eq, gt, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import {
  transactionRevisionTable,
  transactionSettlementTable,
  transactionTable,
} from './transaction.entity.js';
import type {
  InstalmentPlan,
  Recurrence,
  TransactionBundle,
  TransactionDefinition,
  TransactionKind,
  TransactionRevision,
  TransactionSettlement,
  TransactionValues,
} from './transaction.types.js';

/** The database, or the transaction a multi-statement write runs in. */
type Writer = Pick<BetterSQLite3Database, 'insert' | 'update' | 'delete' | 'select'>;

export interface NewTransaction {
  userId: string;
  /** Defaults to `entry`. */
  kind?: TransactionKind;
  startDate: string;
  recurrence: Recurrence | null;
  instalment: InstalmentPlan | null;
  values: TransactionValues;
  /** Exclusive end of the schedule; omitted for an open schedule. */
  stopDate?: string | null;
  /** First date of a later piece of a split series (AD-017); the first revision starts on it. */
  fromDate?: string | null;
  notes?: string | null;
  formerInstalment?: { number: number; total: number } | null;
  /** Changes planned after the first revision, ascending. */
  laterRevisions?: { effectiveFrom: string; values: TransactionValues }[];
  /** Settles the first occurrence with these values. */
  settlement?: TransactionValues;
}

export interface ITransactionRepository {
  /** Saves the definition and its first revision as one unit. */
  create(input: NewTransaction): TransactionBundle;
  /** The whole transaction, with every revision and settlement. */
  getBundle(id: string): TransactionBundle | null;
  /**
   * The user's transactions that may fall in [from, to] (both `YYYY-MM-DD`), with all their
   * revisions and only the settlements dated inside the range.
   */
  listBundlesInRange(userId: string, from: string, to: string): TransactionBundle[];
  /** Drops every revision from `effectiveFrom` on and adds one with these values, as one unit. */
  replaceRevisionsFrom(id: string, effectiveFrom: string, values: TransactionValues): void;
  /** Removes every occurrence from `date` on: its revisions, settlements, and ends the schedule. */
  stopFrom(id: string, date: string): void;
  deleteTransaction(id: string): void;
  /**
   * Moves a one-off transaction from `fromDate` to `toDate` as one unit: its start date, its
   * revision and its settlement, if any. The transaction keeps its id.
   */
  moveOneOff(id: string, fromDate: string, toDate: string): void;
  /**
   * Ends the series at `fromDate` (as `stopFrom`, or deletes it when `fromDate` is its start date)
   * and creates `next`, as one unit. Returns the new series.
   */
  shiftSeries(id: string, fromDate: string, next: NewTransaction): TransactionBundle;
  /**
   * Splits a series at `date` as one unit: removes the transaction when `date` is its first
   * occurrence, otherwise ends it there (as `stopFrom`), then creates `pieces`. Returns them in order.
   */
  splitSeries(id: string, date: string, removeWhole: boolean, pieces: NewTransaction[]): TransactionBundle[];
  /** Replaces the notes shared by every occurrence of the transaction. */
  updateNotes(id: string, notes: string | null): void;
  insertSettlement(input: { transactionId: string; occurrenceDate: string } & TransactionValues): void;
  updateSettlement(transactionId: string, occurrenceDate: string, values: TransactionValues): void;
  deleteSettlement(transactionId: string, occurrenceDate: string): void;
}

export class TransactionRepository implements ITransactionRepository {
  constructor(private db: BetterSQLite3Database) {}

  create(input: NewTransaction): TransactionBundle {
    const id = uuidv4();
    this.db.transaction((tx) => this.insertTransaction(tx, id, input));

    const created = this.getBundle(id);
    if (!created) throw new Error('Failed to create transaction');
    return created;
  }

  private insertTransaction(tx: Writer, id: string, input: NewTransaction): void {
    const now = new Date();
    tx.insert(transactionTable)
      .values({
        id,
        userId: input.userId,
        kind: input.kind ?? 'entry',
        startDate: input.startDate,
        frequency: input.recurrence,
        instalmentStartNumber: input.instalment?.startNumber ?? null,
        instalmentTotal: input.instalment?.total ?? null,
        stopDate: input.stopDate ?? null,
        fromDate: input.fromDate ?? null,
        notes: input.notes ?? null,
        formerInstalmentNumber: input.formerInstalment?.number ?? null,
        formerInstalmentTotal: input.formerInstalment?.total ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const first = input.fromDate ?? input.startDate;
    tx.insert(transactionRevisionTable)
      .values({ transactionId: id, effectiveFrom: first, ...input.values })
      .run();
    for (const revision of input.laterRevisions ?? []) {
      tx.insert(transactionRevisionTable)
        .values({ transactionId: id, effectiveFrom: revision.effectiveFrom, ...revision.values })
        .run();
    }
    if (input.settlement) {
      tx.insert(transactionSettlementTable)
        .values({ transactionId: id, occurrenceDate: first, ...input.settlement, settledAt: now })
        .run();
    }
  }

  getBundle(id: string): TransactionBundle | null {
    const row = this.db.select().from(transactionTable).where(eq(transactionTable.id, id)).get();
    if (!row) return null;
    return {
      definition: this.mapDefinition(row),
      revisions: this.revisionsOf([id]),
      settlements: this.db
        .select()
        .from(transactionSettlementTable)
        .where(eq(transactionSettlementTable.transactionId, id))
        .orderBy(asc(transactionSettlementTable.occurrenceDate))
        .all()
        .map((settlement) => this.mapSettlement(settlement)),
    };
  }

  listBundlesInRange(userId: string, from: string, to: string): TransactionBundle[] {
    const rows = this.db
      .select()
      .from(transactionTable)
      .where(
        and(
          eq(transactionTable.userId, userId),
          lte(transactionTable.startDate, to),
          or(isNull(transactionTable.stopDate), gt(transactionTable.stopDate, from)),
        ),
      )
      .all();
    if (rows.length === 0) return [];

    const ids = rows.map((row) => row.id);
    const revisions = this.revisionsOf(ids);
    const settlements = this.db
      .select()
      .from(transactionSettlementTable)
      .where(
        and(
          inArray(transactionSettlementTable.transactionId, ids),
          gte(transactionSettlementTable.occurrenceDate, from),
          lte(transactionSettlementTable.occurrenceDate, to),
        ),
      )
      .all()
      .map((settlement) => this.mapSettlement(settlement));

    return rows.map((row) => ({
      definition: this.mapDefinition(row),
      revisions: revisions.filter((revision) => revision.transactionId === row.id),
      settlements: settlements.filter((settlement) => settlement.transactionId === row.id),
    }));
  }

  replaceRevisionsFrom(id: string, effectiveFrom: string, values: TransactionValues): void {
    this.db.transaction((tx) => {
      tx.delete(transactionRevisionTable)
        .where(
          and(
            eq(transactionRevisionTable.transactionId, id),
            gte(transactionRevisionTable.effectiveFrom, effectiveFrom),
          ),
        )
        .run();
      tx.insert(transactionRevisionTable)
        .values({ transactionId: id, effectiveFrom, ...values })
        .run();
      tx.update(transactionTable)
        .set({ updatedAt: new Date() })
        .where(eq(transactionTable.id, id))
        .run();
    });
  }

  stopFrom(id: string, date: string): void {
    this.db.transaction((tx) => this.stopWithin(tx, id, date));
  }

  private stopWithin(tx: Writer, id: string, date: string): void {
    tx.delete(transactionRevisionTable)
      .where(
        and(
          eq(transactionRevisionTable.transactionId, id),
          gte(transactionRevisionTable.effectiveFrom, date),
        ),
      )
      .run();
    tx.delete(transactionSettlementTable)
      .where(
        and(
          eq(transactionSettlementTable.transactionId, id),
          gte(transactionSettlementTable.occurrenceDate, date),
        ),
      )
      .run();
    tx.update(transactionTable)
      .set({ stopDate: date, updatedAt: new Date() })
      .where(eq(transactionTable.id, id))
      .run();
  }

  moveOneOff(id: string, fromDate: string, toDate: string): void {
    this.db.transaction((tx) => {
      tx.update(transactionTable)
        .set({ startDate: toDate, updatedAt: new Date() })
        .where(eq(transactionTable.id, id))
        .run();
      tx.update(transactionRevisionTable)
        .set({ effectiveFrom: toDate })
        .where(eq(transactionRevisionTable.transactionId, id))
        .run();
      tx.update(transactionSettlementTable)
        .set({ occurrenceDate: toDate })
        .where(
          and(
            eq(transactionSettlementTable.transactionId, id),
            eq(transactionSettlementTable.occurrenceDate, fromDate),
          ),
        )
        .run();
    });
  }

  shiftSeries(id: string, fromDate: string, next: NewTransaction): TransactionBundle {
    const nextId = uuidv4();
    this.db.transaction((tx) => {
      const row = tx.select().from(transactionTable).where(eq(transactionTable.id, id)).get();
      if (row?.startDate === fromDate || row?.fromDate === fromDate) tx.delete(transactionTable).where(eq(transactionTable.id, id)).run();
      else this.stopWithin(tx, id, fromDate);
      this.insertTransaction(tx, nextId, next);
    });

    const created = this.getBundle(nextId);
    if (!created) throw new Error('Failed to shift the series');
    return created;
  }

  splitSeries(id: string, date: string, removeWhole: boolean, pieces: NewTransaction[]): TransactionBundle[] {
    const ids = pieces.map(() => uuidv4());
    this.db.transaction((tx) => {
      if (removeWhole) tx.delete(transactionTable).where(eq(transactionTable.id, id)).run();
      else this.stopWithin(tx, id, date);
      pieces.forEach((piece, i) => this.insertTransaction(tx, ids[i] as string, piece));
    });
    return ids.map((pieceId) => {
      const created = this.getBundle(pieceId);
      if (!created) throw new Error('Failed to split the series');
      return created;
    });
  }

  updateNotes(id: string, notes: string | null): void {
    this.db
      .update(transactionTable)
      .set({ notes, updatedAt: new Date() })
      .where(eq(transactionTable.id, id))
      .run();
  }

  deleteTransaction(id: string): void {
    this.db.delete(transactionTable).where(eq(transactionTable.id, id)).run();
  }

  insertSettlement(input: { transactionId: string; occurrenceDate: string } & TransactionValues): void {
    this.db.insert(transactionSettlementTable).values({ ...input, settledAt: new Date() }).run();
  }

  updateSettlement(transactionId: string, occurrenceDate: string, values: TransactionValues): void {
    this.db
      .update(transactionSettlementTable)
      .set(values)
      .where(
        and(
          eq(transactionSettlementTable.transactionId, transactionId),
          eq(transactionSettlementTable.occurrenceDate, occurrenceDate),
        ),
      )
      .run();
  }

  deleteSettlement(transactionId: string, occurrenceDate: string): void {
    this.db
      .delete(transactionSettlementTable)
      .where(
        and(
          eq(transactionSettlementTable.transactionId, transactionId),
          eq(transactionSettlementTable.occurrenceDate, occurrenceDate),
        ),
      )
      .run();
  }

  private revisionsOf(ids: string[]): TransactionRevision[] {
    return this.db
      .select()
      .from(transactionRevisionTable)
      .where(inArray(transactionRevisionTable.transactionId, ids))
      .orderBy(asc(transactionRevisionTable.effectiveFrom))
      .all();
  }

  private mapDefinition(row: typeof transactionTable.$inferSelect): TransactionDefinition {
    return {
      id: row.id,
      userId: row.userId,
      kind: row.kind,
      startDate: row.startDate,
      recurrence: row.frequency,
      instalment:
        row.instalmentStartNumber !== null && row.instalmentTotal !== null
          ? { startNumber: row.instalmentStartNumber, total: row.instalmentTotal }
          : null,
      stopDate: row.stopDate,
      fromDate: row.fromDate,
      notes: row.notes,
      formerInstalment:
        row.formerInstalmentNumber !== null && row.formerInstalmentTotal !== null
          ? { number: row.formerInstalmentNumber, total: row.formerInstalmentTotal }
          : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private mapSettlement(row: typeof transactionSettlementTable.$inferSelect): TransactionSettlement {
    return { ...row };
  }
}
