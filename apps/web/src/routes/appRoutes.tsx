import type { RouteObject } from 'react-router';
import { RequireSession, SessionRoot } from './auth';
import { ChangePasswordPage } from './ChangePasswordPage';
import { SignInPage } from './SignInPage';
import { TransactionsPage } from './TransactionsPage';

/** The app's routes. The API answers index.html for each client path (`/sign-in`, `/settings/password`). */
export const appRoutes: RouteObject[] = [
  {
    element: <SessionRoot />,
    children: [
      { path: '/sign-in', element: <SignInPage /> },
      {
        path: '/',
        element: (
          <RequireSession>
            <TransactionsPage />
          </RequireSession>
        ),
      },
      {
        path: '/settings/password',
        element: (
          <RequireSession>
            <ChangePasswordPage />
          </RequireSession>
        ),
      },
    ],
  },
];
