import { ApiError } from '@capital-care/shared';
import { useState, type FormEvent } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { Button, Card, Field, inputClass } from '../components/ui';
import { authClient, signedIn, useSession } from '../lib/session';
import { safeRedirect } from './auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Errors {
  email?: string;
  password?: string;
}

function check(email: string, password: string): Errors {
  const errors: Errors = {};
  if (email.trim() === '') errors.email = 'Enter your email';
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'Enter a valid email';
  if (password === '') errors.password = 'Enter your password';
  return errors;
}

export function SignInPage() {
  const session = useSession();
  const [params] = useSearchParams();
  const target = safeRedirect(params.get('redirect'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session.status === 'signed-in') return <Navigate to={target} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = check(email, password);
    setErrors(found);
    setFailure(null);
    if (found.email || found.password) return;
    setBusy(true);
    try {
      signedIn(await authClient.signIn(email.trim(), password));
    } catch (error) {
      setFailure(
        error instanceof ApiError && error.status === 401
          ? 'Invalid email or password'
          : error instanceof Error
            ? error.message
            : 'Something went wrong'
      );
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-bold text-primary">Capital Care</h1>
      <Card>
        <h2 className="mb-4 text-xl font-bold">Sign in</h2>
        {session.notice ? (
          <p role="status" className="mb-4 text-sm font-medium text-body">
            {session.notice}
          </p>
        ) : null}
        <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
          <Field label="Email" error={errors.email}>
            <input
              type="email"
              autoComplete="username"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password" error={errors.password}>
            <input
              type="password"
              autoComplete="current-password"
              className={inputClass}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {failure ? (
            <p role="alert" className="text-sm font-medium text-error">
              {failure}
            </p>
          ) : null}
          <Button type="submit" disabled={busy} className="w-full">
            Sign in
          </Button>
        </form>
      </Card>
    </main>
  );
}
