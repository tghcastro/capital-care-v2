import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { authClient, signedOut, useSession } from '../lib/session';
import { Button } from './ui';

/** The page header of a signed-in user: who is signed in, Change password and Sign out. */
export function AppHeader() {
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const signOut = async () => {
    try {
      await authClient.signOut();
    } catch {
      // The session is forgotten here whatever the answer; the cookie expires on its own.
    }
    void navigate('/sign-in', { replace: true });
    signedOut('Signed out');
    queryClient.clear();
  };

  return (
    <header className="border-b border-hairline bg-white px-6 py-3">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-primary">
          <Link to="/">Capital Care</Link>
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-medium text-body">
            Signed in as <span>{user?.name}</span>
          </p>
          <Link
            to="/settings/password"
            className="text-sm font-bold text-primary underline-offset-2 hover:underline"
          >
            Change password
          </Link>
          <Button variant="outline" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </div>
    </header>
  );
}
