import { useState, type FormEvent } from 'react';
import { AppHeader } from '../components/AppHeader';
import { Button, Card, Field, inputClass } from '../components/ui';
import { api } from '../lib/api';

export function ChangePasswordPage() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState<{ kind: 'done' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next !== confirm) {
      setMessage({ kind: 'error', text: 'Passwords do not match' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setMessage({ kind: 'done', text: 'Password changed' });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Something went wrong' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-md space-y-4 p-6">
        <Card>
          <h2 className="mb-4 text-xl font-bold">Change password</h2>
          <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
            <Field label="Current password">
              <input
                type="password"
                autoComplete="current-password"
                className={inputClass}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </Field>
            <Field label="New password">
              <input
                type="password"
                autoComplete="new-password"
                className={inputClass}
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            </Field>
            <Field label="Confirm new password">
              <input
                type="password"
                autoComplete="new-password"
                className={inputClass}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            {message ? (
              <p
                role={message.kind === 'error' ? 'alert' : 'status'}
                className={`text-sm font-medium ${message.kind === 'error' ? 'text-error' : 'text-body'}`}
              >
                {message.text}
              </p>
            ) : null}
            <Button type="submit" disabled={busy}>
              Change password
            </Button>
          </form>
        </Card>
      </main>
    </div>
  );
}
