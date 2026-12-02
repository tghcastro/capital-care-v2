import type { Occurrence } from '@capital-care/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../mocks/server';
import { mockApi, occ, renderPage, type ApiState } from './testkit';

// CAP-11: transfers between accounts on the transactions page. Titles carry TR<n>.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-16T12:00:00') });
});
afterEach(() => {
  vi.useRealTimers();
});

const user = () => userEvent.setup();
const SAME = 'source and destination accounts must be different';
const accounts = [
  { id: 'bank', name: 'Bank' },
  { id: 'cash', name: 'Cash' },
  { id: 'wallet', name: 'Wallet' },
];

/** Both sides of a transfer Bank → Cash ("Cash for trip", 200.00 on 2027-03-10). */
function sides(over: Partial<Occurrence> = {}): Occurrence[] {
  const shared = {
    transactionId: 'trip',
    kind: 'transfer' as const,
    date: '2027-03-10',
    description: 'Cash for trip',
    amount: '200',
    destinationAccountId: 'cash',
    ...over,
  };
  return [
    occ({ ...shared, accountId: 'bank', type: 'debit', transfer: { side: 'source', otherAccountId: 'cash' } }),
    occ({ ...shared, accountId: 'cash', type: 'receipt', transfer: { side: 'destination', otherAccountId: 'bank' } }),
  ];
}

/** The listed rows of `description`, each once (an open details panel repeats the text). */
function rows(description: string): HTMLElement[] {
  return [...new Set(screen.getAllByText(description).map((el) => el.closest('li') as HTMLElement))];
}

/** The row of the side in `accountName`. */
async function sideRow(description: string, accountName: string): Promise<HTMLElement> {
  await screen.findAllByText(description);
  // The row's own account is the first name on its subtitle line.
  const row = rows(description).find((r) => r.querySelector('p.text-xs span')?.textContent === accountName);
  if (!row) throw new Error(`no ${description} row in ${accountName}`);
  return row;
}

function term(row: HTMLElement, name: string): string | null {
  const dt = within(row)
    .getAllByText(name)
    .find((el) => el.tagName === 'DT');
  return dt?.nextElementSibling?.textContent ?? null;
}

/** Records writes on occurrences. */
function writes(api: ApiState): { method: string; url: string; body: unknown }[] {
  const sent: { method: string; url: string; body: unknown }[] = [];
  server.use(
    http.patch('/transactions/:id/occurrences/:date', async ({ request }) => {
      sent.push({ method: 'PATCH', url: new URL(request.url).pathname, body: await request.clone().json() });
      return HttpResponse.json(api.occurrences[0]);
    }),
    http.delete('/transactions/:id/occurrences/:date', ({ request }) => {
      sent.push({ method: 'DELETE', url: new URL(request.url).pathname, body: undefined });
      api.occurrences = [];
      return new HttpResponse(null, { status: 204 });
    })
  );
  return sent;
}

async function fillTransfer(u: ReturnType<typeof userEvent.setup>, destination: string) {
  const form = screen.getByRole('form', { name: 'Quick add transaction' });
  await u.type(within(form).getByLabelText('Description'), 'Cash for trip');
  await u.type(within(form).getByLabelText('Amount'), '200');
  await u.selectOptions(within(form).getByLabelText('Category'), 'Food');
  await u.selectOptions(within(form).getByLabelText('Account'), 'Bank');
  await u.selectOptions(within(form).getByLabelText('Type'), 'Transfer');
  await u.selectOptions(within(form).getByLabelText('Destination account'), destination);
  return form;
}

describe('Transfers page', () => {
  it('TR6 choosing Transfer asks for a destination account and sends both accounts', async () => {
    const api = mockApi({ accounts });
    const posted: unknown[] = [];
    server.use(
      http.post('/transactions', async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({ id: 'trip' }, { status: 201 });
      })
    );
    renderPage();
    await screen.findByText('No transactions this month');
    const form = screen.getByRole('form', { name: 'Quick add transaction' });
    expect(within(form).queryByLabelText('Destination account')).toBeNull();
    const u = user();
    await fillTransfer(u, 'Cash');
    expect(within(form).getByLabelText('Type')).toHaveValue('transfer');
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      kind: 'transfer',
      date: '2027-03-16',
      description: 'Cash for trip',
      categoryId: 'c1',
      accountId: 'bank',
      destinationAccountId: 'cash',
      amount: '200',
    });
    expect(api.requests.some((r) => r.method === 'POST')).toBe(false);
  });

  it('TR7 the same account in the form sends nothing and shows the message', async () => {
    mockApi({ accounts });
    const posted: unknown[] = [];
    server.use(
      http.post('/transactions', async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      })
    );
    renderPage();
    await screen.findByText('No transactions this month');
    const u = user();
    const form = await fillTransfer(u, 'Bank');
    await u.click(within(form).getByRole('button', { name: 'Add transaction' }));
    expect(await within(form).findByText(SAME)).toBeInTheDocument();
    expect(posted).toEqual([]);
  });

  it('TR10 the page shows Transfer to and Transfer from as two rows', async () => {
    mockApi({ accounts, occurrences: sides() });
    renderPage();
    const bankRow = await sideRow('Cash for trip', 'Bank');
    const cashRow = await sideRow('Cash for trip', 'Cash');
    expect(bankRow).not.toBe(cashRow);
    expect(rows('Cash for trip')).toHaveLength(2);
    expect(within(bankRow).getByText('Transfer to Cash')).toBeInTheDocument();
    expect(within(cashRow).getByText('Transfer from Bank')).toBeInTheDocument();
  });

  it('TR22 Delete on a transfer asks the transfer confirmation and deletes on confirm', async () => {
    const api = mockApi({ accounts, occurrences: sides() });
    const sent = writes(api);
    renderPage();
    const row = await sideRow('Cash for trip', 'Cash');
    await user().click(within(row).getByRole('button', { name: 'Show details' }));
    await user().click(within(row).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'This transaction is a transfer between accounts. Both sides will be deleted. Do you want to continue?'
      )
    ).toBeInTheDocument();
    await user().click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText('Cash for trip')).toBeNull());
    expect(sent).toEqual([{ method: 'DELETE', url: '/transactions/trip/occurrences/2027-03-10', body: undefined }]);
  });

  it('TR22 End series on a transfer asks the transfer confirmation', async () => {
    const api = mockApi({ accounts, occurrences: sides({ recurrence: 'monthly', series: true }) });
    const sent = writes(api);
    renderPage();
    const row = await sideRow('Cash for trip', 'Bank');
    await user().click(within(row).getByRole('button', { name: 'Show details' }));
    await user().click(within(row).getByRole('button', { name: 'End series from here' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'This transaction is a transfer between accounts. Both sides will be ended from this date. Do you want to continue?'
      )
    ).toBeInTheDocument();
    await user().click(within(dialog).getByRole('button', { name: 'End series' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: 'DELETE', url: '/transactions/trip/occurrences/2027-03-10' });
  });

  it('TR22 cancelling the transfer confirmation sends nothing', async () => {
    const api = mockApi({ accounts, occurrences: sides() });
    const sent = writes(api);
    renderPage();
    const row = await sideRow('Cash for trip', 'Bank');
    await user().click(within(row).getByRole('button', { name: 'Show details' }));
    await user().click(within(row).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    await user().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rows('Cash for trip')).toHaveLength(2);
    expect(sent).toEqual([]);
  });

  it('TR23 the details of a transfer show From and To', async () => {
    mockApi({ accounts, occurrences: sides() });
    renderPage();
    for (const account of ['Bank', 'Cash']) {
      const row = await sideRow('Cash for trip', account);
      await user().click(within(row).getByRole('button', { name: 'Show details' }));
      expect(term(row, 'Type')).toBe('Transfer');
      expect(term(row, 'From')).toBe('Bank');
      expect(term(row, 'To')).toBe('Cash');
    }
  });

  it('TR23 editing a transfer offers the destination account and refuses the same account', async () => {
    const api = mockApi({ accounts, occurrences: sides() });
    const sent = writes(api);
    renderPage();
    const row = await sideRow('Cash for trip', 'Cash');
    await user().click(within(row).getByRole('button', { name: 'Show details' }));
    await user().click(within(row).getByRole('button', { name: 'Edit' }));
    const form = within(row).getByRole('form', { name: 'Edit transaction' });
    expect(within(form).queryByLabelText('Type')).toBeNull();
    expect(within(form).getByLabelText('Account')).toHaveValue('bank');
    expect(within(form).getByLabelText('Destination account')).toHaveValue('cash');

    await user().selectOptions(within(form).getByLabelText('Destination account'), 'Bank');
    await user().click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(row).findByText(SAME)).toBeInTheDocument();
    expect(sent).toEqual([]);

    await user().selectOptions(within(form).getByLabelText('Destination account'), 'Wallet');
    await user().click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      method: 'PATCH',
      url: '/transactions/trip/occurrences/2027-03-10',
      body: { destinationAccountId: 'wallet' },
    });
  });

  it('TR24 settling one side settles the transfer and both rows show it', async () => {
    const api = mockApi({ accounts, occurrences: sides() });
    const settles: string[] = [];
    server.use(
      http.put('/transactions/:id/occurrences/:date/settlement', ({ request }) => {
        settles.push(new URL(request.url).pathname);
        api.occurrences = sides({ status: 'settled' });
        return HttpResponse.json(api.occurrences[0]);
      })
    );
    renderPage();
    const bankRow = await sideRow('Cash for trip', 'Bank');
    await user().click(within(bankRow).getByRole('button', { name: 'Mark as settled' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Mark as unsettled' })).toHaveLength(2));
    expect(settles).toEqual(['/transactions/trip/occurrences/2027-03-10/settlement']);
  });

  it('TR26 a side whose other account was deleted shows No account', async () => {
    const [source] = sides({ destinationAccountId: null });
    const destination = occ({
      transactionId: 'gift',
      kind: 'transfer',
      date: '2027-03-12',
      description: 'Gift money',
      amount: '50',
      accountId: 'cash',
      destinationAccountId: 'cash',
      type: 'receipt',
      transfer: { side: 'destination', otherAccountId: null },
    });
    mockApi({
      accounts,
      occurrences: [{ ...(source as Occurrence), transfer: { side: 'source', otherAccountId: null } }, destination],
    });
    renderPage();
    const sourceRow = await sideRow('Cash for trip', 'Bank');
    expect(within(sourceRow).getByText('Transfer to No account')).toBeInTheDocument();
    const destinationRow = await sideRow('Gift money', 'Cash');
    expect(within(destinationRow).getByText('Transfer from No account')).toBeInTheDocument();
  });
});
