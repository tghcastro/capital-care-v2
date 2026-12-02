import {
  SAME_ACCOUNT_MESSAGE,
  type Account,
  type Category,
  type Occurrence,
  type OccurrencePatch,
} from '@capital-care/shared';
import { useState, type FormEvent } from 'react';
import { Button, Dialog, Field, compactInput as inputClass } from '../../components/ui';
import { api } from '../../lib/api';
import { formatAmount } from '../../lib/money';
import { flattenTree, indented } from '../category/categoryTree';

const REPEATS: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  annually: 'Annually',
};

interface Props {
  item: Occurrence;
  categoryName: string;
  accountName: string;
  /** The category tree as the API returns it. */
  categories: Category[];
  accounts: Account[];
  /** Called after a change, a delete or an end, so the month and the balance are refetched. */
  onChanged: () => void;
}

interface FormValues {
  description: string;
  amount: string;
  type: 'receipt' | 'debit';
  categoryId: string;
  /** For a transfer, its source account. */
  accountId: string;
  /** Only for a transfer. */
  destinationAccountId: string;
  date: string;
  notes: string;
}

/** A transfer's accounts, whichever side the row is: source first. */
function transferAccounts(item: Occurrence): { source: string | null; destination: string | null } {
  if (!item.transfer) return { source: item.accountId, destination: null };
  return item.transfer.side === 'source'
    ? { source: item.accountId, destination: item.transfer.otherAccountId }
    : { source: item.transfer.otherAccountId, destination: item.accountId };
}

function valuesOf(item: Occurrence): FormValues {
  const { source, destination } = transferAccounts(item);
  return {
    description: item.description,
    amount: item.amount,
    type: item.type,
    categoryId: item.categoryId ?? '',
    accountId: source ?? '',
    destinationAccountId: destination ?? '',
    date: item.date,
    notes: item.notes ?? '',
  };
}

/** Only the fields the owner changed; the API decides what the change reaches. */
function changedFields(before: FormValues, after: FormValues): OccurrencePatch {
  const patch: OccurrencePatch = {};
  if (after.description !== before.description) patch.description = after.description;
  if (after.amount !== before.amount) patch.amount = after.amount;
  if (after.type !== before.type) patch.type = after.type;
  if (after.categoryId !== before.categoryId) patch.categoryId = after.categoryId;
  if (after.accountId !== before.accountId) patch.accountId = after.accountId;
  if (after.destinationAccountId !== before.destinationAccountId) {
    patch.destinationAccountId = after.destinationAccountId;
  }
  if (after.date !== before.date) patch.date = after.date;
  if (after.notes !== before.notes) patch.notes = after.notes;
  return patch;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong';
}

/** The expanded row: every field, the totals of an instalment, and Edit, Delete or End series. */
export function TransactionDetails({
  item,
  categoryName,
  accountName,
  categories,
  accounts,
  onChanged,
}: Props) {
  const [editing, setEditing] = useState<FormValues | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const seriesForecast = item.series && item.status === 'forecast';
  const isTransfer = item.transfer !== null;
  const nameOf = (id: string | null) =>
    (id && accounts.find((a) => a.id === id)?.name) || 'No account';

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    if (isTransfer && editing.accountId !== '' && editing.accountId === editing.destinationAccountId) {
      setError(SAME_ACCOUNT_MESSAGE);
      return;
    }
    const patch = changedFields(valuesOf(item), editing);
    if (Object.keys(patch).length === 0) {
      setEditing(null);
      return;
    }
    setError(null);
    setPending(true);
    try {
      await api.editOccurrence(item.transactionId, item.date, patch);
    } catch (err) {
      setError(errorText(err));
      setPending(false);
      return;
    }
    setPending(false);
    setEditing(null);
    onChanged();
  };

  const remove = async () => {
    setError(null);
    setPending(true);
    try {
      await api.deleteOccurrence(item.transactionId, item.date);
    } catch (err) {
      setError(errorText(err));
      setPending(false);
      setConfirming(false);
      return;
    }
    setPending(false);
    setConfirming(false);
    onChanged();
  };

  const set = (field: keyof FormValues) => (value: string) =>
    setEditing((current) => (current ? { ...current, [field]: value } : current));

  return (
    <div className="basis-full space-y-3 border-t border-hairline pt-2 text-sm">
      <dl aria-label="Transaction details" className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        <Row term="Date" value={item.date} />
        <Row term="Description" value={item.description} />
        <Row term="Amount" value={formatAmount(item.amount)} />
        {isTransfer ? (
          <>
            <Row term="Type" value="Transfer" />
            <Row term="From" value={nameOf(transferAccounts(item).source)} />
            <Row term="To" value={nameOf(transferAccounts(item).destination)} />
          </>
        ) : (
          <>
            <Row term="Type" value={item.type === 'receipt' ? 'Receipt' : 'Debit'} />
            <Row term="Account" value={accountName} />
          </>
        )}
        <Row term="Category" value={categoryName} />
        <Row term="Status" value={item.status === 'settled' ? 'Settled' : 'Forecast'} />
        {item.instalment ? (
          <Row term="Instalment" value={`${item.instalment.number} of ${item.instalment.total}`} />
        ) : item.recurrence ? (
          <Row term="Repeats" value={REPEATS[item.recurrence] ?? item.recurrence} />
        ) : null}
        {item.totals ? (
          <>
            <Row term="Up to this instalment" value={formatAmount(item.totals.upToThis)} />
            <Row term="Total" value={formatAmount(item.totals.total)} />
            <Row term="Left" value={formatAmount(item.totals.left)} />
          </>
        ) : null}
        <div className="sm:col-span-2">
          <dt className="text-xs font-medium text-body">Notes</dt>
          <dd className="whitespace-pre-line break-words">{item.notes ?? 'No notes'}</dd>
        </div>
      </dl>

      {editing ? (
        <form aria-label="Edit transaction" onSubmit={save} noValidate className="space-y-3">
          <p className="text-xs font-medium text-body">
            {seriesForecast
              ? 'This change applies to this occurrence and every later one.'
              : 'This change applies to this occurrence only.'}
            {item.series ? ' Notes apply to every occurrence of this series.' : null}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Description">
              <input
                className={inputClass}
                value={editing.description}
                onChange={(e) => set('description')(e.target.value)}
              />
            </Field>
            <Field label="Amount">
              <input
                inputMode="decimal"
                className={inputClass}
                value={editing.amount}
                onChange={(e) => set('amount')(e.target.value)}
              />
            </Field>
            {isTransfer ? null : (
              <Field label="Type">
                <select
                  className={inputClass}
                  value={editing.type}
                  onChange={(e) => set('type')(e.target.value)}
                >
                  <option value="debit">Debit</option>
                  <option value="receipt">Receipt</option>
                </select>
              </Field>
            )}
            <Field label="Category">
              <select
                className={inputClass}
                value={editing.categoryId}
                onChange={(e) => set('categoryId')(e.target.value)}
              >
                <option value="" disabled>Uncategorized</option>
                {flattenTree(categories).map((row) => (
                  <option key={row.item.id} value={row.item.id}>
                    {indented(row)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Account">
              <select
                className={inputClass}
                value={editing.accountId}
                onChange={(e) => set('accountId')(e.target.value)}
              >
                <option value="" disabled>Unassigned</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            {isTransfer ? (
              <Field label="Destination account">
                <select
                  className={inputClass}
                  value={editing.destinationAccountId}
                  onChange={(e) => set('destinationAccountId')(e.target.value)}
                >
                  <option value="" disabled>No account</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
            <Field label="Date">
              <input
                type="date"
                className={inputClass}
                value={editing.date}
                onChange={(e) => set('date')(e.target.value)}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Notes">
                <textarea
                  rows={3}
                  className={inputClass}
                  value={editing.notes}
                  onChange={(e) => set('notes')(e.target.value)}
                />
              </Field>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              Save
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setEditing(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(valuesOf(item))}>
            Edit
          </Button>
          <Button variant="outline" onClick={() => setConfirming(true)}>
            {item.series ? 'End series from here' : 'Delete'}
          </Button>
        </div>
      )}

      {error ? (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      ) : null}

      {confirming ? (
        <Dialog title={item.series ? 'End series' : 'Delete transaction'}>
          <p className="mb-4">
            {isTransfer
              ? item.series
                ? 'This transaction is a transfer between accounts. Both sides will be ended from this date. Do you want to continue?'
                : 'This transaction is a transfer between accounts. Both sides will be deleted. Do you want to continue?'
              : item.series
                ? `End this series from ${item.date}? This occurrence and every later one will be removed.`
                : 'Delete this transaction? This cannot be undone.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending} onClick={() => void remove()}>
              {item.series ? 'End series' : 'Delete'}
            </Button>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function Row({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 sm:block">
      <dt className="text-xs font-medium text-body">{term}</dt>
      <dd className="break-words text-right sm:text-left">{value}</dd>
    </div>
  );
}
