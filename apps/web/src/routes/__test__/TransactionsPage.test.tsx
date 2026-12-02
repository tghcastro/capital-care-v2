import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../mocks/server';
import type { Occurrence } from '@capital-care/shared';
import { mockApi, occ, renderPage, TEST_BEARER } from './testkit';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-16T12:00:00') });
});
afterEach(() => {
  vi.useRealTimers();
});

const user = () => userEvent.setup();

describe('TransactionsPage', () => {
  it('shows Capital Care and alice and sends the bearer token on every request', async () => {
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Capital Care' })).toBeInTheDocument();
    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(api.requests.length).toBeGreaterThanOrEqual(3);
    expect(api.requests.every((r) => r.authorization === TEST_BEARER)).toBe(true);
  });

  it('loads the current month', async () => {
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    expect(api.requests.some((r) => r.url === '/transactions?month=2026-11')).toBe(true);
  });

  it('shows a loading state while occurrences load', async () => {
    mockApi();
    server.use(http.get('/transactions', () => new Promise<never>(() => undefined)));
    renderPage();
    expect(await screen.findByText('Loading transactions…')).toBeInTheDocument();
  });

  it('shows the API detail on failure and Try again refetches', async () => {
    mockApi({ occurrences: [occ()] });
    server.use(
      http.get(
        '/transactions',
        () => HttpResponse.json({ type: 'X', detail: 'Database offline' }, { status: 500 }),
        {
          once: true,
        }
      )
    );
    renderPage();
    expect(await screen.findByText('Database offline')).toBeInTheDocument();
    await user().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Groceries')).toBeInTheDocument();
  });

  it('shows No transactions this month with 0.00 totals', async () => {
    mockApi();
    renderPage();
    expect(await screen.findByText('No transactions this month')).toBeInTheDocument();
    const footer = screen.getByRole('region', { name: 'Monthly summary' });
    for (const label of [
      'Total received',
      'Total debits',
      'Monthly net total',
      'Final available balance',
    ]) {
      expect(within(footer).getByText(label).nextSibling?.textContent).toBe('0.00');
    }
  });

  it('renders every row detail', async () => {
    mockApi({
      occurrences: [
        occ({
          description: 'Pay',
          type: 'receipt',
          amount: '500.01',
          recurrence: 'monthly',
          status: 'settled',
        }),
        occ({ transactionId: 't2', description: 'Lunch', type: 'debit', amount: '100.35' }),
        occ({
          transactionId: 't3',
          description: 'Mystery',
          categoryId: null,
          accountId: null,
          amount: '1',
        }),
      ],
    });
    renderPage();
    const pay = (await screen.findByText('Pay')).closest('li') as HTMLElement;
    expect(within(pay).getByText('Checking')).toBeInTheDocument();
    expect(within(pay).getByText('Food')).toBeInTheDocument();
    expect(within(pay).getByText('+500.01')).toBeInTheDocument();
    expect(within(pay).getByLabelText('Recurring')).toBeInTheDocument();
    expect(within(pay).getByRole('button', { name: 'Mark as unsettled' })).toBeInTheDocument();
    const lunch = screen.getByText('Lunch').closest('li') as HTMLElement;
    expect(within(lunch).getByText('-100.35')).toBeInTheDocument();
    expect(within(lunch).queryByLabelText('Recurring')).toBeNull();
    expect(within(lunch).getByRole('button', { name: 'Mark as settled' })).toBeInTheDocument();
    const mystery = screen.getByText('Mystery').closest('li') as HTMLElement;
    expect(within(mystery).getByText('Uncategorized')).toBeInTheDocument();
    expect(within(mystery).getByText('Unassigned')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '16/11/2026 - Monday' })).toBeInTheDocument();
  });

  it('loads the month picked in the date filter', async () => {
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    await user().selectOptions(screen.getByLabelText('Month'), 'March');
    await user().selectOptions(screen.getByLabelText('Year'), '2025');
    await waitFor(() =>
      expect(api.requests.some((r) => r.url === '/transactions?month=2025-03')).toBe(true)
    );
  });

  it('Next month and Previous month buttons change the month', async () => {
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    await user().click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() =>
      expect(api.requests.some((r) => r.url === '/transactions?month=2026-12')).toBe(true)
    );
    await user().click(screen.getByRole('button', { name: 'Previous month' }));
    await user().click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() =>
      expect(api.requests.some((r) => r.url === '/transactions?month=2026-10')).toBe(true)
    );
  });

  it('Back to top scrolls the window to the top', async () => {
    mockApi({ occurrences: [occ()] });
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    renderPage();
    await screen.findByText('Groceries');
    await user().click(screen.getByRole('button', { name: 'Back to top' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });
});

async function fillQuickAdd(
  u: ReturnType<typeof userEvent.setup>,
  over: { amount?: string; description?: string } = {}
) {
  const form = screen.getByRole('form', { name: 'Quick add transaction' });
  await u.clear(within(form).getByLabelText('Description'));
  await u.type(within(form).getByLabelText('Description'), over.description ?? 'Coffee');
  await u.clear(within(form).getByLabelText('Amount'));
  await u.type(within(form).getByLabelText('Amount'), over.amount ?? '3.5');
  await u.selectOptions(within(form).getByLabelText('Category'), 'Food');
  await u.selectOptions(within(form).getByLabelText('Account'), 'Checking');
  return form;
}

describe('TransactionsPage details', () => {
  it('shows the recurring icon for an instalment-only transaction', async () => {
    mockApi({ occurrences: [occ({ description: 'Sofa', instalment: { number: 1, total: 3 } })] });
    renderPage();
    const row = (await screen.findByText('Sofa')).closest('li') as HTMLElement;
    expect(within(row).getByLabelText('Recurring')).toBeInTheDocument();
  });

  it('shows Something went wrong when a failure carries no detail', async () => {
    mockApi();
    server.use(http.get('/transactions', () => new HttpResponse(null, { status: 500 })));
    renderPage();
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  });
});

describe('TransactionsPage quick add', () => {
  it('quick-add posts a one-off transaction and lists it', async () => {
    const api = mockApi();
    server.use(
      http.post('/transactions', async ({ request }) => {
        const body = (await request.json()) as Record<string, string>;
        api.requests.push({ method: 'POST', url: '/transactions', authorization: TEST_BEARER, body });
        api.occurrences = [
          occ({ description: body.description ?? '', amount: body.amount ?? '0' }),
        ];
        return HttpResponse.json({ id: 't9' }, { status: 201 });
      })
    );
    renderPage();
    await screen.findByText('No transactions this month');
    const u = user();
    const form = await fillQuickAdd(u);
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    expect(await screen.findByText('Coffee')).toBeInTheDocument();
    const post = api.requests.find((r) => r.method === 'POST');
    expect(post?.body).toEqual({
      date: '2026-11-16',
      description: 'Coffee',
      categoryId: 'c1',
      accountId: 'a1',
      amount: '3.5',
      type: 'debit',
    });
  });

  it.each(['daily', 'weekly', 'monthly', 'annually'])(
    'More details sends the chosen recurrence (%s)',
    async (recurrence) => {
      const api = mockApi();
      server.use(
        http.post('/transactions', async ({ request }) => {
          api.requests.push({
            method: 'POST',
            url: '/transactions',
            authorization: TEST_BEARER,
            body: await request.json(),
          });
          return HttpResponse.json({ id: 't9' }, { status: 201 });
        })
      );
      renderPage();
      await screen.findByText('No transactions this month');
      const u = user();
      const form = await fillQuickAdd(u);
      await u.click(within(form).getByRole('button', { name: 'More details' }));
      await u.selectOptions(within(form).getByLabelText('Repeat'), recurrence);
      await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
      await waitFor(() => expect(api.requests.some((r) => r.method === 'POST')).toBe(true));
      const body = api.requests.find((r) => r.method === 'POST')?.body as Record<string, unknown>;
      expect(body.recurrence).toBe(recurrence);
      expect('instalment' in body).toBe(false);
    }
  );

  it('More details sends an instalment and hides recurrence', async () => {
    const api = mockApi();
    server.use(
      http.post('/transactions', async ({ request }) => {
        api.requests.push({
          method: 'POST',
          url: '/transactions',
          authorization: TEST_BEARER,
          body: await request.json(),
        });
        return HttpResponse.json({ id: 't9' }, { status: 201 });
      })
    );
    renderPage();
    await screen.findByText('No transactions this month');
    const u = user();
    const form = await fillQuickAdd(u);
    await u.click(within(form).getByRole('button', { name: 'More details' }));
    await u.selectOptions(within(form).getByLabelText('Repeat'), 'instalments');
    expect(within(form).getByLabelText('Instalment number')).toBeInTheDocument();
    await u.clear(within(form).getByLabelText('Instalment number'));
    await u.type(within(form).getByLabelText('Instalment number'), '1');
    await u.clear(within(form).getByLabelText('Instalment total'));
    await u.type(within(form).getByLabelText('Instalment total'), '3');
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    await waitFor(() => expect(api.requests.some((r) => r.method === 'POST')).toBe(true));
    const body = api.requests.find((r) => r.method === 'POST')?.body as Record<string, unknown>;
    expect(body.instalment).toEqual({ number: 1, total: 3 });
    expect('recurrence' in body).toBe(false);
  });

  it('shows schema messages and posts nothing for amount 0 and a 101 character description', async () => {
    const api = mockApi();
    renderPage();
    await screen.findByText('No transactions this month');
    const u = user();
    const form = await fillQuickAdd(u, { amount: '0' });
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    expect(await within(form).findByText('amount must be greater than zero')).toBeInTheDocument();
    await fillQuickAdd(u, { amount: '5', description: 'x'.repeat(101) });
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    expect(
      await within(form).findByText('description must not exceed 100 characters')
    ).toBeInTheDocument();
    expect(api.requests.some((r) => r.method === 'POST')).toBe(false);
  });

  it('shows the API detail and keeps typed values when create fails', async () => {
    mockApi();
    server.use(
      http.post('/transactions', () =>
        HttpResponse.json(
          { type: 'ValidationError', detail: 'category not found' },
          { status: 400 }
        )
      )
    );
    renderPage();
    await screen.findByText('No transactions this month');
    const u = user();
    const form = await fillQuickAdd(u);
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    expect(await within(form).findByText('category not found')).toBeInTheDocument();
    expect(within(form).getByLabelText('Description')).toHaveValue('Coffee');
    expect(within(form).getByLabelText('Amount')).toHaveValue('3.5');
  });

  it('clears the quick-add form and refetches after create', async () => {
    const api = mockApi();
    server.use(http.post('/transactions', () => HttpResponse.json({ id: 't9' }, { status: 201 })));
    renderPage();
    await screen.findByText('No transactions this month');
    const before = api.requests.filter((r) => r.url.startsWith('/transactions?')).length;
    const u = user();
    const form = await fillQuickAdd(u);
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    await waitFor(() => expect(within(form).getByLabelText('Description')).toHaveValue(''));
    expect(within(form).getByLabelText('Amount')).toHaveValue('');
    await waitFor(() =>
      expect(api.requests.filter((r) => r.url.startsWith('/transactions?')).length).toBeGreaterThan(
        before
      )
    );
  });
});

describe('TransactionsPage settlement', () => {
  it('clicking the icon of a forecast occurrence settles it', async () => {
    const api = mockApi({ occurrences: [occ()] });
    server.use(
      http.put('/transactions/t1/occurrences/2026-11-16/settlement', () => {
        api.requests.push({ method: 'PUT', url: 'settle', authorization: TEST_BEARER, body: undefined });
        api.occurrences = [occ({ status: 'settled' })];
        return HttpResponse.json({});
      })
    );
    renderPage();
    await user().click(await screen.findByRole('button', { name: 'Mark as settled' }));
    expect(await screen.findByRole('button', { name: 'Mark as unsettled' })).toBeInTheDocument();
    expect(api.requests.some((r) => r.url === 'settle')).toBe(true);
  });

  it('clicking the icon of a settled occurrence unsettles it', async () => {
    const api = mockApi({ occurrences: [occ({ status: 'settled' })] });
    server.use(
      http.delete('/transactions/t1/occurrences/2026-11-16/settlement', () => {
        api.occurrences = [occ({ status: 'forecast' })];
        return HttpResponse.json({});
      })
    );
    renderPage();
    await user().click(await screen.findByRole('button', { name: 'Mark as unsettled' }));
    expect(await screen.findByRole('button', { name: 'Mark as settled' })).toBeInTheDocument();
  });

  it('shows the API detail and keeps the icon when settle fails', async () => {
    mockApi({ occurrences: [occ()] });
    server.use(
      http.put('/transactions/t1/occurrences/2026-11-16/settlement', () =>
        HttpResponse.json({ type: 'ConflictError', detail: 'Already settled' }, { status: 409 })
      )
    );
    renderPage();
    await user().click(await screen.findByRole('button', { name: 'Mark as settled' }));
    expect(await screen.findByText('Already settled')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as settled' })).toBeInTheDocument();
  });
});

describe('TransactionsPage settle with a different amount', () => {
  const PATH = '/transactions/t1/occurrences/2026-11-16/settlement';
  const AMOUNT_RULE = 'amount must be a decimal with at most 12 integer digits and 4 decimals';

  /** Answers the settle route like the API: stores the sent amount, or the forecast one. */
  function settleRoute(api: ReturnType<typeof mockApi>) {
    const sent: unknown[] = [];
    server.use(
      http.put(PATH, async ({ request }) => {
        const body = (await request.json()) as { amount?: string };
        sent.push(body);
        const current = api.occurrences[0] ?? occ();
        api.occurrences = [
          { ...current, status: 'settled', amount: body.amount ?? current.amount },
        ];
        return HttpResponse.json(api.occurrences[0]);
      })
    );
    return sent;
  }

  async function openEntry() {
    await user().click(
      await screen.findByRole('button', { name: 'Settle with a different amount' })
    );
    return screen.getByLabelText('Settled amount');
  }

  it('SD1 one click settles with no amount and opens no amount entry', async () => {
    const api = mockApi({ occurrences: [occ({ amount: '60' })] });
    const sent = settleRoute(api);
    renderPage();
    await user().click(await screen.findByRole('button', { name: 'Mark as settled' }));
    expect(await screen.findByRole('button', { name: 'Mark as unsettled' })).toBeInTheDocument();
    expect(sent).toEqual([{}]);
    expect(screen.queryByLabelText('Settled amount')).toBeNull();
  });

  it.each(['60', '100.35'])(
    'SD2 opens the Settled amount field filled with the forecast amount %s',
    async (amount) => {
      mockApi({ occurrences: [occ({ amount })] });
      renderPage();
      const field = await openEntry();
      expect(field).toHaveValue(amount);
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    }
  );

  it('SD3 Confirm without a change settles with the forecast amount and closes the entry', async () => {
    const api = mockApi({ occurrences: [occ({ amount: '60' })] });
    const sent = settleRoute(api);
    renderPage();
    await openEntry();
    await user().click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('button', { name: 'Mark as unsettled' })).toBeInTheDocument();
    expect(sent).toEqual([{ amount: '60' }]);
    expect(screen.queryByLabelText('Settled amount')).toBeNull();
  });

  it('SD4 Confirm with 72.35 settles with 72.35 and shows the row settled at -72.35', async () => {
    const api = mockApi({ occurrences: [occ({ amount: '60' })] });
    const sent = settleRoute(api);
    renderPage();
    const field = await openEntry();
    await user().clear(field);
    await user().type(field, '72.35');
    await user().click(screen.getByRole('button', { name: 'Confirm' }));
    const row = (await screen.findByRole('button', { name: 'Mark as unsettled' })).closest(
      'li'
    ) as HTMLElement;
    expect(sent).toEqual([{ amount: '72.35' }]);
    expect(within(row).getByText('-72.35')).toBeInTheDocument();
    expect(screen.queryByText('-60.00')).toBeNull();
  });

  it.each([
    ['0', 'amount must be greater than zero'],
    ['-5', AMOUNT_RULE],
    ['', AMOUNT_RULE],
    ['abc', AMOUNT_RULE],
    ['12.34567', AMOUNT_RULE],
    ['1234567890123', AMOUNT_RULE],
  ])('SD5 rejects "%s" with "%s" and sends nothing', async (amount, message) => {
    const api = mockApi({ occurrences: [occ({ amount: '60' })] });
    const sent = settleRoute(api);
    renderPage();
    const field = await openEntry();
    await user().clear(field);
    if (amount) await user().type(field, amount);
    await user().click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('Settled amount')).toHaveValue(amount);
    expect(sent).toEqual([]);
    expect(api.requests.some((r) => r.method === 'PUT')).toBe(false);
    expect(screen.getByRole('button', { name: 'Mark as settled' })).toBeInTheDocument();
  });

  it('SD5 accepts 999999999999.9999', async () => {
    const api = mockApi({ occurrences: [occ({ amount: '60' })] });
    const sent = settleRoute(api);
    renderPage();
    const field = await openEntry();
    await user().clear(field);
    await user().type(field, '999999999999.9999');
    await user().click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('button', { name: 'Mark as unsettled' })).toBeInTheDocument();
    expect(sent).toEqual([{ amount: '999999999999.9999' }]);
  });

  it('SD6 Cancel closes the entry, sends nothing and keeps the forecast', async () => {
    const api = mockApi({ occurrences: [occ({ amount: '60' })] });
    const sent = settleRoute(api);
    renderPage();
    const field = await openEntry();
    await user().clear(field);
    await user().type(field, '72.35');
    await user().click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Settled amount')).toBeNull();
    const row = screen
      .getByRole('button', { name: 'Mark as settled' })
      .closest('li') as HTMLElement;
    expect(within(row).getByText('-60.00')).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('SD7 shows the API message and keeps the forecast when the settlement is rejected', async () => {
    mockApi({ occurrences: [occ({ amount: '60' })] });
    server.use(
      http.put(PATH, () =>
        HttpResponse.json({ type: 'ConflictError', detail: 'Already settled' }, { status: 409 })
      )
    );
    renderPage();
    const field = await openEntry();
    await user().clear(field);
    await user().type(field, '72.35');
    await user().click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Already settled')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as settled' })).toBeInTheDocument();
  });

  it('SD8 a settled occurrence offers no different amount', async () => {
    mockApi({
      occurrences: [
        occ({ transactionId: 't1', description: 'Paid bill', status: 'settled' }),
        occ({ transactionId: 't2', description: 'Open bill' }),
      ],
    });
    renderPage();
    const paid = (await screen.findByText('Paid bill')).closest('li') as HTMLElement;
    const open = screen.getByText('Open bill').closest('li') as HTMLElement;
    expect(
      within(paid).queryByRole('button', { name: 'Settle with a different amount' })
    ).toBeNull();
    expect(
      within(open).getByRole('button', { name: 'Settle with a different amount' })
    ).toBeInTheDocument();
  });

  it('SD15 settling another row keeps the open entry and its typed amount', async () => {
    const api = mockApi({
      occurrences: [
        occ({ transactionId: 't1', description: 'Electricity', amount: '60' }),
        occ({ transactionId: 't2', description: 'Water', amount: '30' }),
      ],
    });
    server.use(
      http.put('/transactions/t2/occurrences/2026-11-16/settlement', () => {
        api.occurrences = [
          api.occurrences[0] as Occurrence,
          occ({ transactionId: 't2', description: 'Water', amount: '30', status: 'settled' }),
        ];
        return HttpResponse.json({});
      })
    );
    renderPage();
    const electricity = (await screen.findByText('Electricity')).closest('li') as HTMLElement;
    const water = screen.getByText('Water').closest('li') as HTMLElement;
    await user().click(
      within(electricity).getByRole('button', { name: 'Settle with a different amount' })
    );
    const field = screen.getByLabelText('Settled amount');
    await user().clear(field);
    await user().type(field, '72.35');
    await user().click(within(water).getByRole('button', { name: 'Mark as settled' }));
    expect(
      await within(water).findByRole('button', { name: 'Mark as unsettled' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Settled amount')).toHaveValue('72.35');
  });

  it('SD16 Confirm sends one settle request while the first is pending', async () => {
    mockApi({ occurrences: [occ({ amount: '60' })] });
    let puts = 0;
    let answer: () => void = () => undefined;
    server.use(
      http.put(PATH, async () => {
        puts += 1;
        await new Promise<void>((resolve) => (answer = resolve));
        return HttpResponse.json({});
      })
    );
    renderPage();
    await openEntry();
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    await user().click(confirm);
    await waitFor(() => expect(puts).toBe(1));
    await user().click(confirm);
    expect(confirm).toBeDisabled();
    answer();
    await waitFor(() => expect(screen.queryByLabelText('Settled amount')).toBeNull());
    expect(puts).toBe(1);
  });
});
