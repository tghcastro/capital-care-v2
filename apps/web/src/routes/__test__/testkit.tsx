import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Account, Category, MonthBalance, Occurrence } from '@capital-care/shared';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { http, HttpResponse } from 'msw';
import { resetSession } from '../../lib/session';
import { server } from '../../mocks/server';
import { TransactionsPage } from '../TransactionsPage';

export function occ(over: Partial<Occurrence> = {}): Occurrence {
  return {
    transactionId: 't1',
    kind: 'entry',
    destinationAccountId: null,
    transfer: null,
    date: '2026-11-16',
    description: 'Groceries',
    categoryId: 'c1',
    accountId: 'a1',
    type: 'debit',
    amount: '100.35',
    recurrence: null,
    instalment: null,
    status: 'forecast',
    notes: null,
    series: Boolean(over.recurrence ?? over.instalment),
    totals: null,
    ...over,
  };
}

/** As GET /categories answers: a tree, alphabetical at each level. */
export const categories: Category[] = [
  { id: 'c1', name: 'Food', description: null, parentId: null, children: [] },
  { id: 'c2', name: 'Salary', description: null, parentId: null, children: [] },
];
export const accounts: Account[] = [
  { id: 'a2', name: 'Savings' },
  { id: 'a1', name: 'Checking' },
];

export interface ApiState {
  occurrences: Occurrence[];
  /** What GET /transactions/balance answers with no category param. */
  balance: MonthBalance;
  /** What it answers while a category param is sent. */
  categoryBalance: MonthBalance;
  categories: Category[];
  accounts: Account[];
  /** `authorization` is the Authorization header the request carried. */
  requests: { method: string; url: string; authorization: string | null; body: unknown }[];
}

/** Answers every endpoint the page uses from `state`; later `server.use` calls override it. */
export function mockApi(partial: Partial<ApiState> = {}): ApiState {
  const state: ApiState = {
    occurrences: [],
    balance: { days: [], totals: { received: '0', debits: '0', net: '0', finalBalance: '0' } },
    categoryBalance: { days: [], totals: null },
    categories,
    accounts,
    requests: [],
    ...partial,
  };
  const record = async (request: Request) => {
    let body: unknown = undefined;
    if (request.method !== 'GET' && request.method !== 'DELETE')
      body = await request.clone().json();
    state.requests.push({
      method: request.method,
      url: new URL(request.url).pathname + new URL(request.url).search,
      authorization: request.headers.get('authorization'),
      body,
    });
  };
  server.use(
    http.get('/transactions', async ({ request }) => {
      await record(request);
      // Stands in for the API's filter: any id within a param, both params together, none = null.
      const search = new URL(request.url).searchParams;
      const matches = (selected: string[], id: string | null) =>
        selected.length === 0 || selected.includes(id ?? 'none');
      const occurrences = state.occurrences.filter(
        (o) =>
          matches(search.getAll('category'), o.categoryId) &&
          matches(search.getAll('account'), o.accountId)
      );
      return HttpResponse.json({ occurrences });
    }),
    http.get('/transactions/balance', async ({ request }) => {
      await record(request);
      const search = new URL(request.url).searchParams;
      return HttpResponse.json(search.has('category') ? state.categoryBalance : state.balance);
    }),
    http.get('/categories', async ({ request }) => {
      await record(request);
      return HttpResponse.json({ categories: state.categories });
    }),
    http.get('/accounts', async ({ request }) => {
      await record(request);
      return HttpResponse.json({ accounts: state.accounts });
    })
  );
  return state;
}

/** The access token of the signed-in test user, as the page holds it in memory. */
export const TEST_TOKEN = 'test-token';
export const TEST_BEARER = `Bearer ${TEST_TOKEN}`;

/** Renders the transactions page for a signed-in user (alice). */
export function renderPage(): void {
  resetSession({
    status: 'signed-in',
    accessToken: TEST_TOKEN,
    user: { id: 'u-alice', email: 'alice@capital-care.test', name: 'alice' },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}
