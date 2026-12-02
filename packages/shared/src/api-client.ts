import type { CreateTransactionInput } from './transaction.schema.js';

export type TransactionType = 'receipt' | 'debit';
export type Recurrence = 'daily' | 'weekly' | 'monthly' | 'annually';

export interface Occurrence {
  transactionId: string;
  /** `transfer`: one transaction listed as two sides, a debit in the source and a receipt in the destination. */
  kind: 'entry' | 'transfer';
  date: string;
  description: string;
  categoryId: string | null;
  /** The account of this side. */
  accountId: string | null;
  /** Only for a transfer: its destination account. */
  destinationAccountId: string | null;
  /** Null for an entry; for a transfer, which side this is and the account on the other side. */
  transfer: { side: 'source' | 'destination'; otherAccountId: string | null } | null;
  type: TransactionType;
  amount: string;
  recurrence: Recurrence | null;
  instalment: { number: number; total: number } | null;
  status: 'forecast' | 'settled';
  notes: string | null;
  /** True for an occurrence of a recurring or instalment series. */
  series: boolean;
  /** Only for an occurrence of an instalment series: decimal strings computed by the API. */
  totals: { upToThis: string; total: string; left: string } | null;
}

/** The fields of an occurrence a change can send; only the changed ones are sent. */
export interface OccurrencePatch {
  description?: string;
  categoryId?: string;
  accountId?: string;
  /** Only for a transfer. */
  destinationAccountId?: string;
  amount?: string;
  type?: TransactionType;
  date?: string;
  notes?: string;
}

/** The balance of one month, as GET /transactions/balance computes it. */
export interface MonthBalance {
  /** One entry per date with occurrences, ascending: the balance after that day. */
  days: { date: string; balance: string }[];
  /** Null while a category filter is active. */
  totals: { received: string; debits: string; net: string; finalBalance: string } | null;
}

/** Selected ids; `none` selects transactions with no category / no account. Empty = no filter. */
export interface MonthFilters {
  categoryIds: readonly string[];
  accountIds: readonly string[];
}

const NO_FILTER: MonthFilters = { categoryIds: [], accountIds: [] };

/** `month=YYYY-MM`, then one `category` / `account` param per selected id. */
function monthQuery(month: string, filters: MonthFilters): string {
  const params = new URLSearchParams({ month });
  for (const id of filters.categoryIds) params.append('category', id);
  for (const id of filters.accountIds) params.append('account', id);
  return params.toString();
}

export interface Category {
  id: string;
  name: string;
  description: string | null;
  /** Null on a top-level category. */
  parentId: string | null;
  /** Sent by `GET /categories`, which nests the tree, alphabetical at each level. */
  children?: Category[];
}

/** What creating or editing a category sends; `parentId: null` moves it to the top level. */
export interface CategoryInput {
  name: string;
  description?: string | null;
  parentId?: string | null;
}

export interface Account {
  id: string;
  name: string;
}

/**
 * A non-2xx answer: `detail` is the API's message when it sent one. An unexpected failure carries
 * a `reference` that matches the server's log entry; the message then shows the generic text and
 * the reference, so the person can quote it.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly reference: string | undefined;
  constructor(status: number, detail: string, reference?: string) {
    super(reference ? `Something went wrong (reference: ${reference})` : detail);
    this.name = 'ApiError';
    this.status = status;
    this.reference = reference;
  }
}

/** What the API shows of the signed-in user. */
export interface PublicUser {
  id: string;
  email: string;
  name: string;
}

/** The answer of `POST /auth/sign-in` and `POST /auth/refresh`. */
export interface SignedIn {
  accessToken: string;
  /** Lifetime of the access token, in seconds. */
  expiresIn: number;
  user: PublicUser;
}

type RequestInitLite = { method: string; headers: Record<string, string>; body?: string; credentials: 'same-origin' };

function initOf(method: string, body: unknown, headers: Record<string, string> = {}): RequestInitLite {
  const init: RequestInitLite = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return init;
}

/** A non-2xx answer as an `ApiError`, with the API's `detail` and `reference` when it sent them. */
async function errorOf(response: Response): Promise<ApiError> {
  let detail = 'Something went wrong';
  let reference: string | undefined;
  try {
    const parsed: unknown = await response.json();
    if (typeof parsed === 'object' && parsed !== null) {
      if ('detail' in parsed && typeof parsed.detail === 'string' && parsed.detail) {
        detail = parsed.detail;
      }
      if ('reference' in parsed && typeof parsed.reference === 'string' && parsed.reference) {
        reference = parsed.reference;
      }
    }
  } catch {
    // keep the generic message
  }
  return new ApiError(response.status, detail, reference);
}

/**
 * The `/auth` calls that need no access token. The refresh token travels only in the HttpOnly
 * `cc_refresh` cookie, which the browser sends by itself; no script ever reads it.
 */
export function createAuthClient({ baseUrl }: { baseUrl: string }) {
  return {
    async signIn(email: string, password: string): Promise<SignedIn> {
      const response = await fetch(`${baseUrl}/auth/sign-in`, initOf('POST', { email, password }));
      if (!response.ok) throw await errorOf(response);
      return (await response.json()) as SignedIn;
    },
    /** A new access token from the session cookie, or `null` when there is no active session. */
    async refresh(): Promise<SignedIn | null> {
      const response = await fetch(`${baseUrl}/auth/refresh`, initOf('POST', undefined));
      if (!response.ok) return null;
      return (await response.json()) as SignedIn;
    },
    async signOut(): Promise<void> {
      await fetch(`${baseUrl}/auth/sign-out`, initOf('POST', undefined));
    },
  };
}

export type AuthClient = ReturnType<typeof createAuthClient>;

export interface ApiClientOptions {
  baseUrl: string;
  /** The access token held in memory, or `null` when signed out. */
  getAccessToken: () => string | null;
  /** Renews the access token after a `401`; resolves the new token, or `null` when that fails. */
  refreshAccessToken: () => Promise<string | null>;
  /** Called when a `401` could not be cured by one refresh: the session has expired. */
  onSessionExpired?: () => void;
}

/**
 * The typed API client. It is the only place that sets the `Authorization: Bearer` header;
 * components and hooks never set it. A `401` triggers one refresh and one repeat of the request.
 */
export function createApiClient({ baseUrl, getAccessToken, refreshAccessToken, onSessionExpired }: ApiClientOptions) {
  async function send(method: string, path: string, body: unknown, token: string | null): Promise<Response> {
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    return fetch(`${baseUrl}${path}`, initOf(method, body, headers));
  }

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response = await send(method, path, body, getAccessToken());
    if (response.status === 401) {
      const token = await refreshAccessToken();
      if (token) response = await send(method, path, body, token);
      if (response.status === 401) onSessionExpired?.();
    }
    if (!response.ok) throw await errorOf(response);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  const occurrence = (id: string, date: string) =>
    `/transactions/${encodeURIComponent(id)}/occurrences/${date}`;

  return {
    changePassword: (currentPassword: string, newPassword: string) =>
      request<undefined>('POST', '/auth/password', { currentPassword, newPassword }),
    async listMonth(month: string, filters: MonthFilters = NO_FILTER): Promise<Occurrence[]> {
      const body = await request<{ occurrences: Occurrence[] }>(
        'GET',
        `/transactions?${monthQuery(month, filters)}`,
      );
      return body.occurrences;
    },
    getBalance: (month: string, filters: MonthFilters = NO_FILTER) =>
      request<MonthBalance>('GET', `/transactions/balance?${monthQuery(month, filters)}`),
    createTransaction: (input: CreateTransactionInput) => request<unknown>('POST', '/transactions', input),
    settle: (id: string, date: string, amount?: string) =>
      request<unknown>('PUT', `${occurrence(id, date)}/settlement`, amount === undefined ? {} : { amount }),
    unsettle: (id: string, date: string) => request<unknown>('DELETE', `${occurrence(id, date)}/settlement`),
    editOccurrence: (id: string, date: string, patch: OccurrencePatch) =>
      request<Occurrence>('PATCH', occurrence(id, date), patch),
    /** Deletes a one-off, or ends a series from this occurrence on. */
    deleteOccurrence: (id: string, date: string) => request<undefined>('DELETE', occurrence(id, date)),
    async listCategories(): Promise<Category[]> {
      return (await request<{ categories: Category[] }>('GET', '/categories')).categories;
    },
    createCategory: (input: CategoryInput) => request<Category>('POST', '/categories', input),
    updateCategory: (id: string, input: CategoryInput) =>
      request<Category>('PATCH', `/categories/${encodeURIComponent(id)}`, input),
    deleteCategory: (id: string) => request<undefined>('DELETE', `/categories/${encodeURIComponent(id)}`),
    async listAccounts(): Promise<Account[]> {
      return (await request<{ accounts: Account[] }>('GET', '/accounts')).accounts;
    },
    createAccount: (input: { name: string }) => request<Account>('POST', '/accounts', input),
    updateAccount: (id: string, input: { name: string }) =>
      request<Account>('PATCH', `/accounts/${encodeURIComponent(id)}`, input),
    deleteAccount: (id: string) => request<undefined>('DELETE', `/accounts/${encodeURIComponent(id)}`),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
