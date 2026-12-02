import { Decimal } from 'decimal.js';
import type { AccountService } from '../account/account.service.js';
import type { CategoryService } from '../category/category.service.js';
import { ConflictError, NotFoundError, ValidationError } from '../shared/errors.js';
import {
  SAME_ACCOUNT_MESSAGE,
  type CreateTransactionInput,
  type SettleInput,
  type UpdateTransactionInput,
} from './transaction.dto.js';
import type { ITransactionRepository, NewTransaction } from './transaction.repository.js';
import {
  instalmentNumber,
  isOccurrenceDate,
  occurrencesInMonth,
  type ScheduleSpec,
} from './transaction.schedule.js';
import type {
  InstalmentTotals,
  Occurrence,
  Transaction,
  TransactionBundle,
  TransactionValues,
} from './transaction.types.js';

/**
 * The filters of a month view. Empty means no filter; `null` selects occurrences with no category
 * or no account. Within one list any id matches; the two lists combine with AND.
 */
export interface MonthFilters {
  categoryIds: (string | null)[];
  accountIds: (string | null)[];
}

export interface MonthBalance {
  /** One entry per date with occurrences, ascending: the balance after that day. */
  days: { date: string; balance: string }[];
  /** Null while a category filter is active: only the selected month counts then. */
  totals: { received: string; debits: string; net: string; finalBalance: string } | null;
}

const NO_FILTER: MonthFilters = { categoryIds: [], accountIds: [] };

function matches(selected: (string | null)[], id: string | null): boolean {
  return selected.length === 0 || selected.includes(id);
}

function matchesFilters(occurrence: Occurrence, filters: MonthFilters): boolean {
  return (
    matches(filters.categoryIds, occurrence.categoryId) &&
    matches(filters.accountIds, occurrence.accountId)
  );
}

function signed(occurrence: Occurrence): Decimal {
  const amount = new Decimal(occurrence.amount);
  return occurrence.type === 'receipt' ? amount : amount.negated();
}

/** The values after `patch`; fields it does not send keep their value. */
function patched(base: TransactionValues, patch: UpdateTransactionInput): TransactionValues {
  return {
    description: patch.description ?? base.description,
    categoryId: patch.categoryId ?? base.categoryId,
    accountId: patch.accountId ?? base.accountId,
    destinationAccountId: patch.destinationAccountId ?? base.destinationAccountId,
    type: patch.type ?? base.type,
    amount: patch.amount ?? base.amount,
  };
}

/**
 * An entry is listed once. A transfer is listed as two sides with the same values: its source
 * side (a debit in `accountId`) and its destination side (a receipt in `destinationAccountId`).
 */
function sidesOf(occurrence: Occurrence): Occurrence[] {
  if (occurrence.transfer === null) return [occurrence];
  return [
    occurrence,
    {
      ...occurrence,
      accountId: occurrence.destinationAccountId,
      type: 'receipt',
      transfer: { side: 'destination', otherAccountId: occurrence.accountId },
    },
  ];
}

/** Lists a transfer's source side before its destination side. */
function sideOrder(occurrence: Occurrence): number {
  return occurrence.transfer?.side === 'destination' ? 1 : 0;
}

/** `YYYY-MM` one month earlier. */
function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) - 1;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** `YYYY-MM` one month later. */
function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) + 1;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** How far ahead a shifted schedule is searched for its end: 100 years. */
const SHIFT_SEARCH_MONTHS = 1200;

/** Every `YYYY-MM` from `from` to `to`, both included. */
function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let month = to; month >= from; month = previousMonth(month)) months.unshift(month);
  return months;
}

export class TransactionService {
  constructor(
    private repository: ITransactionRepository,
    private accounts: Pick<AccountService, 'getAccount'>,
    private categories: Pick<CategoryService, 'getCategory' | 'descendantIds'>,
  ) {}

  createTransaction(userId: string, input: CreateTransactionInput): Transaction {
    this.requireOwnReferences(userId, input.categoryId, input.accountId, input.destinationAccountId);
    const kind = input.kind ?? 'entry';

    const bundle = this.repository.create({
      userId,
      kind,
      startDate: input.date,
      recurrence: input.instalment ? 'monthly' : (input.recurrence ?? null),
      instalment: input.instalment
        ? { startNumber: input.instalment.number, total: input.instalment.total }
        : null,
      values: {
        description: input.description,
        categoryId: input.categoryId,
        accountId: input.accountId,
        destinationAccountId: kind === 'transfer' ? (input.destinationAccountId ?? null) : null,
        // A transfer is stored as its source side, a debit; the schema guarantees an entry's type.
        type: kind === 'transfer' ? 'debit' : (input.type ?? 'debit'),
        amount: input.amount,
      },
      notes: input.notes ?? null,
    });

    const { definition } = bundle;
    const first = this.valuesOn(bundle, definition.startDate);
    return {
      id: definition.id,
      userId: definition.userId,
      kind: definition.kind,
      date: definition.startDate,
      ...first,
      notes: definition.notes,
      recurrence: input.instalment ? null : definition.recurrence,
      instalment: definition.instalment
        ? { number: definition.instalment.startNumber, total: definition.instalment.total }
        : null,
      createdAt: definition.createdAt,
      updatedAt: definition.updatedAt,
    };
  }

  /**
   * The balance of `month` for the occurrences matching `filters`. Without a category filter the
   * month opens with every matching occurrence dated before it and the totals are returned; with
   * one it opens at 0 and the totals are not returned.
   */
  balance(userId: string, month: string, requested: MonthFilters): MonthBalance {
    const filters = this.withDescendants(userId, requested);
    const byCategory = filters.categoryIds.length > 0;
    let running = byCategory ? new Decimal(0) : this.openingBalance(userId, month, filters);
    const opening = running;
    let received = new Decimal(0);
    let debits = new Decimal(0);
    const days: MonthBalance['days'] = [];

    // Without an account filter both sides of a transfer are listed and cancel out: no money came
    // in or went out, so neither counts in the totals. With one, each listed side counts as its type.
    const countTransfers = filters.accountIds.length > 0;
    for (const occurrence of this.listMonth(userId, month, filters)) {
      if (occurrence.transfer === null || countTransfers) {
        if (occurrence.type === 'receipt') received = received.plus(occurrence.amount);
        else debits = debits.plus(occurrence.amount);
      }
      running = running.plus(signed(occurrence));
      const last = days[days.length - 1];
      if (last && last.date === occurrence.date) last.balance = running.toFixed();
      else days.push({ date: occurrence.date, balance: running.toFixed() });
    }

    const net = received.minus(debits);
    return {
      days,
      totals: byCategory
        ? null
        : {
            received: received.toFixed(),
            debits: debits.toFixed(),
            net: net.toFixed(),
            finalBalance: opening.plus(net).toFixed(),
          },
    };
  }

  /** Every matching occurrence dated before `month`, settled or forecast: receipts minus debits. */
  private openingBalance(userId: string, month: string, filters: MonthFilters): Decimal {
    const lastMonth = previousMonth(month);
    let total = new Decimal(0);
    for (const bundle of this.repository.listBundlesInRange(userId, '0000-01-01', `${lastMonth}-31`)) {
      for (const each of monthsBetween(bundle.definition.startDate.slice(0, 7), lastMonth)) {
        for (const date of this.datesInMonth(bundle, each)) {
          for (const side of sidesOf(this.occurrenceOn(bundle, date))) {
            if (matchesFilters(side, filters)) total = total.plus(signed(side));
          }
        }
      }
    }
    return total;
  }

  /** A category filter selects the category and all its descendants (AD-013); `null` stays. */
  private withDescendants(userId: string, filters: MonthFilters): MonthFilters {
    const ids = filters.categoryIds.filter((id): id is string => id !== null);
    if (ids.length === 0) return filters;
    const none = filters.categoryIds.includes(null) ? [null] : [];
    return { ...filters, categoryIds: [...none, ...this.categories.descendantIds(userId, ids)] };
  }

  /** Every occurrence dated in `month` (`YYYY-MM`) matching `filters`, ordered by date, description, then id. */
  listMonth(userId: string, month: string, requested: MonthFilters = NO_FILTER): Occurrence[] {
    const filters = this.withDescendants(userId, requested);
    const from = `${month}-01`;
    const to = `${month}-31`;
    const occurrences: Occurrence[] = [];

    for (const bundle of this.repository.listBundlesInRange(userId, from, to)) {
      for (const date of this.datesInMonth(bundle, month)) {
        for (const side of sidesOf(this.occurrenceOn(bundle, date))) {
          if (matchesFilters(side, filters)) occurrences.push(side);
        }
      }
    }

    return occurrences.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.description.toLowerCase().localeCompare(b.description.toLowerCase()) ||
        a.transactionId.localeCompare(b.transactionId) ||
        sideOrder(a) - sideOrder(b),
    );
  }

  /**
   * Changes one occurrence. A settled one (always a one-off) changes alone. A forecast one changes
   * from its date on, replacing any change planned for later dates; in a series, a change from an
   * occurrence that is not the first of its piece splits the series there (AD-017, AD-018). Notes
   * alone change on every occurrence of the piece without a split. A new `date` moves a one-off,
   * settlement included, or shifts a series from this occurrence on (see `shiftSeries`).
   */
  editOccurrence(
    userId: string,
    id: string,
    date: string,
    patch: UpdateTransactionInput,
  ): Occurrence {
    const bundle = this.requireOccurrence(userId, id, date);
    this.requireOwnReferences(userId, patch.categoryId, patch.accountId, patch.destinationAccountId);
    this.requireValidKindPatch(bundle, date, patch);

    const moving = patch.date !== undefined && patch.date !== date;
    if (moving && this.isSeries(bundle)) return this.shiftSeries(bundle, date, patch);

    const settlement = bundle.settlements.find((s) => s.occurrenceDate === date);
    const base: TransactionValues = settlement ?? this.valuesOn(bundle, date);

    // Only real changes count: a field sent with its current value neither changes nor splits.
    const current: Record<string, unknown> = { ...base, date, notes: bundle.definition.notes };
    const changed = Object.entries(patch).filter(
      ([key, value]) => value !== undefined && value !== current[key],
    );
    if (changed.length === 0) return this.occurrenceOn(bundle, date);
    if (changed.every(([key]) => key === 'notes') && patch.notes !== undefined) {
      this.repository.updateNotes(id, patch.notes);
      return this.occurrenceOn(this.requireBundle(userId, id), date);
    }
    const next = patched(base, patch);

    if (!settlement && this.isSeries(bundle) && date !== this.firstDate(bundle)) {
      const { definition } = bundle;
      const [piece] = this.repository.splitSeries(id, date, false, [
        {
          userId: definition.userId,
          startDate: definition.startDate,
          recurrence: definition.recurrence,
          instalment: definition.instalment,
          kind: definition.kind,
          stopDate: definition.stopDate,
          fromDate: date,
          notes: patch.notes !== undefined ? patch.notes : definition.notes,
          values: next,
        },
      ]);
      if (!piece) throw new Error('Failed to split the series');
      return this.occurrenceOn(piece, date);
    }

    if (settlement) this.repository.updateSettlement(id, date, next);
    else this.repository.replaceRevisionsFrom(id, date, next);
    if (patch.notes !== undefined) this.repository.updateNotes(id, patch.notes);

    if (moving && patch.date !== undefined) {
      this.repository.moveOneOff(id, date, patch.date);
      return this.occurrenceOn(this.requireBundle(userId, id), patch.date);
    }
    return this.occurrenceOn(this.requireBundle(userId, id), date);
  }

  /**
   * Moves a forecast occurrence of a series to `patch.date`: the series ends before it, keeping
   * its earlier occurrences, and a new series with the same recurrence starts on the new date with
   * the values in force on the old one (and the patch), instalment numbers continuing. A series
   * holds no settlements (AD-017), so nothing settled is dropped.
   */
  private shiftSeries(
    bundle: TransactionBundle,
    date: string,
    patch: UpdateTransactionInput,
  ): Occurrence {
    const { definition } = bundle;

    const base = this.valuesOn(bundle, date);
    const number = instalmentNumber(this.spec(bundle), date);
    const startDate = patch.date ?? date;
    const instalment =
      definition.instalment && number !== null
        ? { startNumber: number, total: definition.instalment.total }
        : null;
    const next = this.repository.shiftSeries(definition.id, date, {
      userId: definition.userId,
      kind: definition.kind,
      startDate,
      recurrence: definition.recurrence,
      instalment,
      stopDate: this.shiftedStop(bundle, date, {
        startDate,
        recurrence: definition.recurrence,
        instalment,
      }),
      notes: patch.notes !== undefined ? patch.notes : definition.notes,
      values: patched(base, patch),
    });
    return this.occurrenceOn(next, next.definition.startDate);
  }

  /**
   * The end of a shifted series: a stopped series keeps the number of occurrences it had left from
   * `date`, so the new one stops at its next occurrence after that many; an open one stays open.
   */
  private shiftedStop(bundle: TransactionBundle, date: string, next: ScheduleSpec): string | null {
    const { stopDate } = bundle.definition;
    if (stopDate === null) return null;

    let left = 0;
    for (const month of monthsBetween(date.slice(0, 7), stopDate.slice(0, 7))) {
      left += this.datesInMonth(bundle, month).filter((d) => d >= date).length;
    }

    let month = next.startDate.slice(0, 7);
    let seen = 0;
    for (let i = 0; i < SHIFT_SEARCH_MONTHS; i += 1, month = nextMonth(month)) {
      for (const d of occurrencesInMonth(next, month)) {
        if (d < next.startDate) continue;
        if (seen === left) return d;
        seen += 1;
      }
    }
    return null;
  }

  private isSeries(bundle: TransactionBundle): boolean {
    return bundle.definition.recurrence !== null || bundle.definition.instalment !== null;
  }

  /** The first occurrence of the transaction's piece: its `fromDate`, or its start date. */
  private firstDate(bundle: TransactionBundle): string {
    return bundle.definition.fromDate ?? bundle.definition.startDate;
  }

  /** The next occurrence of the piece after `date`, or null when there is none. */
  private nextDate(bundle: TransactionBundle, date: string): string | null {
    const { stopDate } = bundle.definition;
    let month = date.slice(0, 7);
    for (let i = 0; i < SHIFT_SEARCH_MONTHS; i += 1, month = nextMonth(month)) {
      if (stopDate !== null && month > stopDate.slice(0, 7)) return null;
      const later = this.datesInMonth(bundle, month).find((d) => d > date);
      if (later) return later;
    }
    return null;
  }

  /**
   * Removes the occurrence and every later one of its piece; earlier ones stay as they were.
   * Later pieces of a split series and one-offs settled out of it are not touched (AD-019).
   */
  stopFrom(userId: string, id: string, date: string): void {
    const bundle = this.requireOccurrence(userId, id, date);
    if (date === this.firstDate(bundle)) this.repository.deleteTransaction(id);
    else this.repository.stopFrom(id, date);
  }

  /**
   * Settles an occurrence. In a series it becomes a settled one-off and the series splits around
   * it: the earlier occurrences end just before it and the later ones form a new piece with the
   * same schedule anchor, values, planned changes and notes (AD-017).
   */
  settle(userId: string, id: string, date: string, input: SettleInput): Occurrence {
    const bundle = this.requireOccurrence(userId, id, date);
    if (bundle.settlements.some((s) => s.occurrenceDate === date)) {
      throw new ConflictError('This occurrence is already settled');
    }

    const values = this.valuesOn(bundle, date);
    const settled: TransactionValues = { ...values, amount: input.amount ?? values.amount };
    if (!this.isSeries(bundle)) {
      this.repository.insertSettlement({ transactionId: id, occurrenceDate: date, ...settled });
      return this.occurrenceOn(this.requireBundle(userId, id), date);
    }

    const { definition } = bundle;
    const number = instalmentNumber(this.spec(bundle), date);
    const pieces: NewTransaction[] = [
      {
        userId: definition.userId,
        kind: definition.kind,
        startDate: date,
        recurrence: null,
        instalment: null,
        notes: definition.notes,
        formerInstalment:
          definition.instalment && number !== null
            ? { number, total: definition.instalment.total }
            : null,
        values,
        settlement: settled,
      },
    ];
    const next = this.nextDate(bundle, date);
    if (next !== null) {
      pieces.push({
        userId: definition.userId,
        kind: definition.kind,
        startDate: definition.startDate,
        recurrence: definition.recurrence,
        instalment: definition.instalment,
        stopDate: definition.stopDate,
        fromDate: next,
        notes: definition.notes,
        values: this.valuesOn(bundle, next),
        laterRevisions: bundle.revisions
          .filter((revision) => revision.effectiveFrom > next)
          .map(
            ({ effectiveFrom, description, categoryId, accountId, destinationAccountId, type, amount }) => ({
              effectiveFrom,
              values: { description, categoryId, accountId, destinationAccountId, type, amount },
            }),
          ),
      });
    }

    const [oneOff] = this.repository.splitSeries(id, date, date === this.firstDate(bundle), pieces);
    if (!oneOff) throw new Error('Failed to split the series');
    return this.occurrenceOn(oneOff, date);
  }

  unsettle(userId: string, id: string, date: string): Occurrence {
    const bundle = this.requireOccurrence(userId, id, date);
    if (!bundle.settlements.some((s) => s.occurrenceDate === date)) {
      throw new ConflictError('This occurrence is not settled');
    }

    this.repository.deleteSettlement(id, date);
    return this.occurrenceOn(this.requireBundle(userId, id), date);
  }

  private requireBundle(userId: string, id: string): TransactionBundle {
    const bundle = this.repository.getBundle(id);
    if (!bundle || bundle.definition.userId !== userId) {
      throw new NotFoundError('Transaction not found');
    }
    return bundle;
  }

  private requireOccurrence(userId: string, id: string, date: string): TransactionBundle {
    const bundle = this.requireBundle(userId, id);
    if (!this.isOccurrence(bundle, date)) throw new NotFoundError('Occurrence not found');
    return bundle;
  }

  private requireOwnReferences(
    userId: string,
    categoryId: string | undefined,
    accountId: string | undefined,
    destinationAccountId?: string,
  ): void {
    if (categoryId !== undefined) {
      this.requireFound('categoryId', () => this.categories.getCategory(categoryId, userId));
    }
    if (accountId !== undefined) {
      this.requireFound('accountId', () => this.accounts.getAccount(accountId, userId));
    }
    if (destinationAccountId !== undefined) {
      this.requireFound('destinationAccountId', () =>
        this.accounts.getAccount(destinationAccountId, userId),
      );
    }
  }

  /**
   * A transfer takes no `type` and keeps its two accounts different; an entry takes no
   * destination. Checked against the values the occurrence would have after the patch.
   */
  private requireValidKindPatch(
    bundle: TransactionBundle,
    date: string,
    patch: UpdateTransactionInput,
  ): void {
    if (bundle.definition.kind !== 'transfer') {
      if (patch.destinationAccountId !== undefined) {
        throw new ValidationError('destinationAccountId is only for a transfer');
      }
      return;
    }
    if (patch.type !== undefined) throw new ValidationError('type must not be sent for a transfer');
    const settlement = bundle.settlements.find((s) => s.occurrenceDate === date);
    const next = patched(settlement ?? this.valuesOn(bundle, date), patch);
    if (next.accountId !== null && next.accountId === next.destinationAccountId) {
      throw new ValidationError(SAME_ACCOUNT_MESSAGE);
    }
  }

  private requireFound(field: string, lookup: () => unknown): void {
    try {
      lookup();
    } catch (err) {
      if (err instanceof NotFoundError) {
        throw new ValidationError(`${field} must be an existing one of yours`);
      }
      throw err;
    }
  }

  private spec(bundle: TransactionBundle): ScheduleSpec {
    const { startDate, recurrence, instalment } = bundle.definition;
    return { startDate, recurrence, instalment };
  }

  private datesInMonth(bundle: TransactionBundle, month: string): string[] {
    return occurrencesInMonth(this.spec(bundle), month).filter((date) => this.inPiece(bundle, date));
  }

  private isOccurrence(bundle: TransactionBundle, date: string): boolean {
    return isOccurrenceDate(this.spec(bundle), date) && this.inPiece(bundle, date);
  }

  /** True when `date` lies between the piece's `fromDate` (inclusive) and `stopDate` (exclusive). */
  private inPiece(bundle: TransactionBundle, date: string): boolean {
    const { fromDate, stopDate } = bundle.definition;
    return (fromDate === null || date >= fromDate) && (stopDate === null || date < stopDate);
  }

  /**
   * For instalment n of a piece whose last instalment is N, at amount a: up to this = n × a,
   * total = N × a, left = total − up to this. N is the piece's last remaining instalment.
   */
  private totalsOf(bundle: TransactionBundle, date: string, amount: string): InstalmentTotals | null {
    const { instalment, stopDate } = bundle.definition;
    const spec = this.spec(bundle);
    const number = instalmentNumber(spec, date);
    if (!instalment || number === null) return null;
    const stopNumber = stopDate === null ? null : instalmentNumber(spec, stopDate);
    const last = stopNumber === null ? instalment.total : Math.min(instalment.total, stopNumber - 1);
    const a = new Decimal(amount);
    const upToThis = a.times(number);
    const total = a.times(last);
    return { upToThis: upToThis.toFixed(), total: total.toFixed(), left: total.minus(upToThis).toFixed() };
  }

  /** The values in force on `date`: those of the latest revision effective on or before it. */
  private valuesOn(bundle: TransactionBundle, date: string): TransactionValues {
    let inForce = bundle.revisions[0];
    for (const revision of bundle.revisions) {
      if (revision.effectiveFrom <= date) inForce = revision;
    }
    if (!inForce) throw new Error('Transaction has no revision');
    return {
      description: inForce.description,
      categoryId: inForce.categoryId,
      accountId: inForce.accountId,
      destinationAccountId: inForce.destinationAccountId,
      type: inForce.type,
      amount: inForce.amount,
    };
  }

  private occurrenceOn(bundle: TransactionBundle, date: string): Occurrence {
    const { definition } = bundle;
    const settlement = bundle.settlements.find((s) => s.occurrenceDate === date);
    const values = settlement ?? this.valuesOn(bundle, date);
    const number = instalmentNumber(this.spec(bundle), date);

    return {
      transactionId: definition.id,
      kind: definition.kind,
      // The transaction itself is the source side; `sidesOf` adds the destination side.
      transfer:
        definition.kind === 'transfer'
          ? { side: 'source', otherAccountId: values.destinationAccountId }
          : null,
      date,
      description: values.description,
      categoryId: values.categoryId,
      accountId: values.accountId,
      destinationAccountId: values.destinationAccountId,
      type: values.type,
      amount: values.amount,
      recurrence: definition.instalment ? null : definition.recurrence,
      instalment:
        definition.instalment && number !== null
          ? { number, total: definition.instalment.total }
          : definition.formerInstalment,
      status: settlement ? 'settled' : 'forecast',
      notes: definition.notes,
      series: this.isSeries(bundle),
      totals: settlement ? null : this.totalsOf(bundle, date, values.amount),
    };
  }
}
