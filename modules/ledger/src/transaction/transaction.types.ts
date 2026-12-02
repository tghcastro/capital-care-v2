export type TransactionType = 'receipt' | 'debit';
export type Recurrence = 'daily' | 'weekly' | 'monthly' | 'annually';
export type OccurrenceStatus = 'forecast' | 'settled';
/** `transfer`: one transaction listed as two sides, a debit in the source account and a receipt in the destination. */
export type TransactionKind = 'entry' | 'transfer';

/** The values of one occurrence: what a user sees and can edit. */
export interface TransactionValues {
  description: string;
  categoryId: string | null;
  /** For a transfer, the source account. */
  accountId: string | null;
  /** Only for a transfer: the account the money goes to; null for an entry. */
  destinationAccountId: string | null;
  /** A transfer is stored as `debit` (its source side). */
  type: TransactionType;
  /** Canonical decimal string, for example "229" or "0.5". */
  amount: string;
}

export interface InstalmentPlan {
  /** The number of the occurrence that falls on the start date. */
  startNumber: number;
  total: number;
}

/** The schedule of a transaction. Calendar dates are `YYYY-MM-DD` text (AD-001). */
export interface TransactionDefinition {
  id: string;
  userId: string;
  kind: TransactionKind;
  startDate: string;
  recurrence: Recurrence | null;
  instalment: InstalmentPlan | null;
  /** Exclusive: occurrences from this date on were removed. */
  stopDate: string | null;
  /**
   * Inclusive: occurrences before this date belong to an earlier piece of a split series; null
   * means from the start date. The start date stays the schedule's anchor (AD-017).
   */
  fromDate: string | null;
  /** Free text shared by every occurrence; null when there is none. */
  notes: string | null;
  /** The instalment a one-off was settled out of, kept as a label only. */
  formerInstalment: { number: number; total: number } | null;
  createdAt: Date;
  updatedAt: Date;
}

/** The values in force from `effectiveFrom` until the next revision. */
export interface TransactionRevision extends TransactionValues {
  transactionId: string;
  effectiveFrom: string;
}

/** An occurrence the owner settled, with the values it was settled with. */
export interface TransactionSettlement extends TransactionValues {
  transactionId: string;
  occurrenceDate: string;
  settledAt: Date;
}

export interface TransactionBundle {
  definition: TransactionDefinition;
  /** Ascending by `effectiveFrom`; the first one is effective from the start date. */
  revisions: TransactionRevision[];
  settlements: TransactionSettlement[];
}

/** A transaction as returned on creation: its first occurrence's values. */
export interface Transaction extends TransactionValues {
  kind: TransactionKind;
  notes: string | null;
  id: string;
  userId: string;
  date: string;
  recurrence: Recurrence | null;
  instalment: { number: number; total: number } | null;
  createdAt: Date;
  updatedAt: Date;
}

/** How much of an instalment series is up to an occurrence, its total and what is left. */
export interface InstalmentTotals {
  upToThis: string;
  total: string;
  left: string;
}

/** Which side of a transfer an occurrence is, and the account on the other side. */
export interface TransferSide {
  side: 'source' | 'destination';
  otherAccountId: string | null;
}

export interface Occurrence extends TransactionValues {
  transactionId: string;
  kind: TransactionKind;
  /** Null for an entry. */
  transfer: TransferSide | null;
  date: string;
  recurrence: Recurrence | null;
  instalment: { number: number; total: number } | null;
  status: OccurrenceStatus;
  notes: string | null;
  /** True for an occurrence of a recurring or instalment series. */
  series: boolean;
  /** Only for an occurrence of an instalment series; computed from its own piece (AD-018). */
  totals: InstalmentTotals | null;
}
