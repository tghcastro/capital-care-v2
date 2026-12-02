import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../lib/api';
import { resetSession } from '../../lib/session';
import { server } from '../../mocks/server';
import { appRoutes } from '../appRoutes';

// The whole app (routes, session, API client) against MSW. Each test starts as a fresh page load.

const EMAIL = 'user1@capital-care.test';
const PASSWORD = 'correct-password-1';
const USER = { id: 'u1', email: EMAIL, name: 'Test User 1' };

interface Recorded {
  method: string;
  path: string;
  authorization: string | null;
  xUserId: string | null;
  body: unknown;
}

interface Backend {
  /** Whether the browser holds an active session cookie: refresh answers 200. */
  cookie: boolean;
  /** The token refresh hands out next. */
  refreshToken: string;
  /** The token sign-in hands out. */
  signInToken: string;
  /** The only access token data routes accept. */
  validToken: string;
  /** What POST /auth/password answers. */
  passwordAnswer: { status: number; detail?: string };
  requests: Recorded[];
}

let backend: Backend;

function grant(token: string) {
  return { accessToken: token, expiresIn: 900, user: USER };
}

function count(path: string): number {
  return backend.requests.filter((r) => r.path === path).length;
}

beforeEach(() => {
  backend = {
    cookie: false,
    refreshToken: 'restored-token',
    signInToken: 'signed-in-token',
    validToken: 'restored-token',
    passwordAnswer: { status: 204 },
    requests: [],
  };
  const record = async (request: Request) => {
    const url = new URL(request.url);
    let body: unknown;
    if (request.method === 'POST') body = await request.clone().json().catch(() => undefined);
    backend.requests.push({
      method: request.method,
      path: url.pathname,
      authorization: request.headers.get('authorization'),
      xUserId: request.headers.get('x-user-id'),
      body,
    });
  };
  const data = (answer: object) => async ({ request }: { request: Request }) => {
    await record(request);
    if (request.headers.get('authorization') !== `Bearer ${backend.validToken}`) {
      return HttpResponse.json(
        { type: 'UnauthorizedError', detail: 'Authentication required' },
        { status: 401 }
      );
    }
    return HttpResponse.json(answer);
  };
  server.use(
    http.post('/auth/refresh', async ({ request }) => {
      await record(request);
      if (!backend.cookie) {
        return HttpResponse.json({ type: 'UnauthorizedError', detail: 'Authentication required' }, { status: 401 });
      }
      return HttpResponse.json(grant(backend.refreshToken));
    }),
    http.post('/auth/sign-in', async ({ request }) => {
      await record(request);
      const body = (await request.clone().json()) as { email: string; password: string };
      if (body.email !== EMAIL || body.password !== PASSWORD) {
        return HttpResponse.json({ type: 'UnauthorizedError', detail: 'Invalid email or password' }, { status: 401 });
      }
      backend.cookie = true;
      backend.validToken = backend.signInToken;
      return HttpResponse.json(grant(backend.signInToken));
    }),
    http.post('/auth/sign-out', async ({ request }) => {
      await record(request);
      backend.cookie = false;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/auth/password', async ({ request }) => {
      await record(request);
      if (request.headers.get('authorization') !== `Bearer ${backend.validToken}`) {
        return HttpResponse.json({ type: 'UnauthorizedError', detail: 'Authentication required' }, { status: 401 });
      }
      const { status, detail } = backend.passwordAnswer;
      return status === 204
        ? new HttpResponse(null, { status: 204 })
        : HttpResponse.json({ type: 'ValidationError', detail }, { status });
    }),
    http.get('/transactions', data({ occurrences: [] })),
    http.get('/transactions/balance', data({ days: [], totals: { received: '0', debits: '0', net: '0', finalBalance: '0' } })),
    http.get('/categories', data({ categories: [] })),
    http.get('/accounts', data({ accounts: [] }))
  );
});

function renderApp(path: string) {
  resetSession();
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  return { router, unmount: view.unmount };
}

const user = () => userEvent.setup();

async function signIn(email = EMAIL, password = PASSWORD) {
  const u = user();
  await u.type(await screen.findByLabelText('Email'), email);
  if (password) await u.type(screen.getByLabelText('Password'), password);
  await u.click(screen.getByRole('button', { name: 'Sign in' }));
}

/** The transactions page is shown: its month controls render. */
async function onTransactionsPage() {
  expect(await screen.findByRole('button', { name: 'Previous month' })).toBeInTheDocument();
}

describe('Auth pages', () => {
  it('BA30 the app shows a loading state until the session is restored', async () => {
    let answer: (() => void) | undefined;
    server.use(
      http.post('/auth/refresh', () => new Promise<Response>((resolve) => {
        answer = () => resolve(HttpResponse.json(grant('restored-token')));
      }))
    );
    renderApp('/');

    expect(await screen.findByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    expect(count('/transactions')).toBe(0);

    answer?.();
    await onTransactionsPage();
  });

  it('BA31 a signed-out user is sent to sign-in and back to the page requested', async () => {
    const { router } = renderApp('/settings/password');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();

    await signIn();

    expect(await screen.findByLabelText('Current password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/password');
  });

  it('BA32 signing in from the sign-in page shows the transactions page', async () => {
    const { router } = renderApp('/sign-in');
    await signIn();
    await onTransactionsPage();
    expect(router.state.location.pathname).toBe('/');
  });

  it('BA33 a signed-in user opening sign-in sees the transactions page', async () => {
    backend.cookie = true;
    const { router } = renderApp('/sign-in');
    await onTransactionsPage();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('BA34 the sign-in form checks its fields before sending', async () => {
    renderApp('/sign-in');
    const u = user();
    const submit = await screen.findByRole('button', { name: 'Sign in' });

    await u.click(submit);
    expect(await screen.findByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();

    await u.type(screen.getByLabelText('Email'), 'not-an-email');
    await u.type(screen.getByLabelText('Password'), 'something');
    await u.click(submit);
    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument();
    expect(screen.queryByText('Enter your password')).not.toBeInTheDocument();

    expect(count('/auth/sign-in')).toBe(0);
  });

  it('BA35 a rejected sign-in shows the message and keeps the email', async () => {
    renderApp('/sign-in');
    await signIn(EMAIL, 'wrong-password-1');

    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue(EMAIL);
    expect(count('/auth/sign-in')).toBe(1);
  });

  it('BA36 a 401 refreshes once and repeats the request', async () => {
    backend.cookie = true;
    backend.refreshToken = 'restored-token';
    backend.validToken = 'restored-token';
    renderApp('/');
    await onTransactionsPage();
    await waitFor(() => expect(count('/accounts')).toBeGreaterThan(0));
    expect(count('/auth/refresh')).toBe(1);

    // The access token expires on the server; the next refresh hands out a new one.
    backend.validToken = 'renewed-token';
    backend.refreshToken = 'renewed-token';
    backend.requests = [];
    const accounts = await api.listAccounts();

    expect(accounts).toEqual([]);
    expect(count('/auth/refresh')).toBe(1);
    const calls = backend.requests.filter((r) => r.path === '/accounts');
    expect(calls.map((r) => r.authorization)).toEqual(['Bearer restored-token', 'Bearer renewed-token']);
  });

  it('BA36 an expired session shows sign-in with Session expired and returns after sign-in', async () => {
    backend.cookie = true;
    const { router } = renderApp('/settings/password');
    const u = user();
    await u.type(await screen.findByLabelText('Current password'), 'old-password-12');

    // The session ends on the server: the token is refused and the refresh fails.
    backend.validToken = 'nothing';
    backend.cookie = false;
    await u.type(screen.getByLabelText('New password'), 'new-password-123');
    await u.type(screen.getByLabelText('Confirm new password'), 'new-password-123');
    await u.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByText('Session expired')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');

    await signIn();
    expect(await screen.findByLabelText('Current password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/password');
  });

  it('BA37 sign out ends the session and shows Signed out', async () => {
    backend.cookie = true;
    const { router } = renderApp('/');
    await onTransactionsPage();

    await user().click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText('Signed out')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(count('/auth/sign-out')).toBe(1);

    backend.requests = [];
    await expect(api.listAccounts()).rejects.toThrow();
    expect(backend.requests.find((r) => r.path === '/accounts')?.authorization).toBeNull();
  });

  it('BA38 the header opens the change-password page', async () => {
    backend.cookie = true;
    const { router } = renderApp('/');
    await onTransactionsPage();

    await user().click(screen.getByRole('link', { name: 'Change password' }));

    expect(await screen.findByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm new password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/password');
  });

  it('BA39 changing the password shows the outcome', async () => {
    backend.cookie = true;
    renderApp('/settings/password');
    const u = user();
    const current = await screen.findByLabelText('Current password');
    const next = screen.getByLabelText('New password');
    const confirm = screen.getByLabelText('Confirm new password');
    const submit = screen.getByRole('button', { name: 'Change password' });

    // A different confirmation: no request.
    await u.type(current, 'old-password-12');
    await u.type(next, 'new-password-123');
    await u.type(confirm, 'new-password-124');
    await u.click(submit);
    expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();
    expect(count('/auth/password')).toBe(0);

    // Matching values: sent, then "Password changed" and empty fields.
    await u.clear(confirm);
    await u.type(confirm, 'new-password-123');
    await u.click(submit);
    expect(await screen.findByText('Password changed')).toBeInTheDocument();
    expect(backend.requests.find((r) => r.path === '/auth/password')?.body).toEqual({
      currentPassword: 'old-password-12',
      newPassword: 'new-password-123',
    });
    expect(current).toHaveValue('');
    expect(next).toHaveValue('');
    expect(confirm).toHaveValue('');

    // The API refuses: its detail is shown.
    backend.passwordAnswer = { status: 400, detail: 'Current password is incorrect' };
    await u.type(current, 'wrong-password-1');
    await u.type(next, 'new-password-123');
    await u.type(confirm, 'new-password-123');
    await u.click(submit);
    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();
  });

  it('BA40 the access token lives only in memory', async () => {
    localStorage.clear();
    sessionStorage.clear();
    // Restored through refresh, data loaded, then signed out and signed in again.
    backend.cookie = true;
    renderApp('/');
    await onTransactionsPage();
    await waitFor(() => expect(count('/accounts')).toBeGreaterThan(0));
    await user().click(screen.getByRole('button', { name: 'Sign out' }));
    await signIn();
    await onTransactionsPage();

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  it('BA41 requests carry the bearer token and no X-User-Id', async () => {
    backend.cookie = true;
    renderApp('/');
    await onTransactionsPage();
    await waitFor(() => expect(count('/accounts')).toBeGreaterThan(0));

    const data = backend.requests.filter((r) => !r.path.startsWith('/auth/'));
    expect(data.length).toBeGreaterThanOrEqual(4);
    for (const r of data) {
      expect(r.authorization).toBe('Bearer restored-token');
      expect(r.xUserId).toBeNull();
    }
  });

  it('BA41 a redirect target off this site shows the transactions page', async () => {
    for (const target of ['//evil.example', 'https://evil.example']) {
      backend.cookie = false;
      const { router, unmount } = renderApp(`/sign-in?redirect=${encodeURIComponent(target)}`);
      await signIn();
      await onTransactionsPage();
      expect(router.state.location.pathname).toBe('/');
      unmount();
    }
  });
});
