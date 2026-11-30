import { settleSchema } from '@capital-care/shared';
import { useState, type FormEvent } from 'react';
import { Button, Field, compactInput } from '../../components/ui';

interface Props {
  /** The occurrence's forecast amount, as the API returns it. */
  forecast: string;
  onConfirm: (amount: string) => void;
  onCancel: () => void;
  pending: boolean;
}

/** Entry for settling an occurrence at the amount actually paid or received. */
export function SettleAmount({ forecast, onConfirm, onCancel, pending }: Props) {
  const [amount, setAmount] = useState(forecast);
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = settleSchema.required().safeParse({ amount });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    onConfirm(parsed.data.amount);
  };

  return (
    <form
      aria-label="Settle with a different amount"
      onSubmit={submit}
      noValidate
      className="flex basis-full flex-wrap items-start gap-3 pt-2"
    >
      <div className="w-48">
        <Field label="Settled amount" error={error}>
          <input
            inputMode="decimal"
            className={compactInput}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
      </div>
      <div className="flex gap-2 pt-5">
        <Button type="submit" disabled={pending} className="!py-2">
          Confirm
        </Button>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
