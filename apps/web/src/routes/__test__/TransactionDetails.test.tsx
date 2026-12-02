import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../mocks/server';
import { mockApi, occ, renderPage, type ApiState } from './testkit';

// CAP-9: details, edit, delete and end series on the transactions page. Titles carry TD<n>.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-16T12:00:00') });
});
afterEach(() => {
  vi.useRealTimers();
});

const user = () => userEvent.setup();

/** Records PATCH and DELETE on occurrences; answers with `patchAnswer` for PATCH. */
function writeRoutes(
  api: ApiState,
  patchAnswer: () => Response = () => HttpResponse.json(occ())
): { method: string; url: string; body: unknown }[] {
  const sent: { method: string; url: string; body: unknown }[] = [];
  server.use(
    http.patch('/transactions/:id/occurrences/:date', async ({ request }) => {
      sent.push({
        method: 'PATCH',
        url: new URL(request.url).pathname,
        body: await request.clone().json(),
      });
      return patchAnswer();
    }),
    http.delete('/transactions/:id/occurrences/:date', ({ request }) => {
      sent.push({ method: 'DELETE', url: new URL(request.url).pathname, body: undefined });
      api.occurrences = [];
      return new HttpResponse(null, { status: 204 });
    })
  );
  return sent;
}

async function openDetails(description: string): Promise<HTMLElement> {
  const row = (await screen.findByText(description)).closest('li') as HTMLElement;
  await user().click(within(row).getByRole('button', { name: 'Show details' }));
  return row;
}

function term(row: HTMLElement, name: string): string | null {
  const dt = within(row)
    .getAllByText(name)
    .find((el) => el.tagName === 'DT');
  return dt?.nextElementSibling?.textContent ?? null;
}

const carLoan = () =>
  occ({
    transactionId: 'loan',
    description: 'Car loan',
    amount: '20',
    instalment: { number: 17, total: 48 },
    totals: { upToThis: '340', total: '960', left: '620' },
    notes: 'Bank: ACME',
  });
const condo = () =>
  occ({
    transactionId: 'condo',
    date: '2027-01-05',
    description: 'Condo fees',
    amount: '450',
    recurrence: 'monthly',
  });
const dentist = () =>
  occ({ transactionId: 'dentist', date: '2026-11-20', description: 'Dentist', amount: '150' });

describe('Transaction details page', () => {
  it('TD29 Show details shows every field and the totals of an instalment', async () => {
    mockApi({ occurrences: [carLoan()] });
    renderPage();
    const row = await openDetails('Car loan');
    expect(term(row, 'Date')).toBe('2026-11-16');
    expect(term(row, 'Description')).toBe('Car loan');
    expect(term(row, 'Amount')).toBe('20.00');
    expect(term(row, 'Type')).toBe('Debit');
    expect(term(row, 'Account')).toBe('Checking');
    expect(term(row, 'Category')).toBe('Food');
    expect(term(row, 'Status')).toBe('Forecast');
    expect(term(row, 'Instalment')).toBe('17 of 48');
    expect(term(row, 'Notes')).toBe('Bank: ACME');
    expect(term(row, 'Up to this instalment')).toBe('340.00');
    expect(term(row, 'Total')).toBe('960.00');
    expect(term(row, 'Left')).toBe('620.00');
  });

  it('TD29 a monthly entry shows Repeats Monthly and no totals, and Hide details hides them', async () => {
    mockApi({ occurrences: [condo(), dentist()] });
    renderPage();
    const row = await openDetails('Condo fees');
    expect(term(row, 'Repeats')).toBe('Monthly');
    expect(term(row, 'Notes')).toBe('No notes');
    expect(within(row).queryByText('Up to this instalment')).toBeNull();
    const dentistRow = await openDetails('Dentist');
    expect(within(dentistRow).queryByText('Left')).toBeNull();
    expect(within(dentistRow).queryByText('Repeats')).toBeNull();
    await user().click(within(row).getByRole('button', { name: 'Hide details' }));
    expect(within(row).queryByLabelText('Transaction details')).toBeNull();
    expect(within(row).queryByText('Repeats')).toBeNull();
    expect(within(row).getByText('Condo fees')).toBeInTheDocument();
  });

  it('TD30 Edit opens the form with the current values', async () => {
    mockApi({ occurrences: [carLoan()] });
    renderPage();
    const row = await openDetails('Car loan');
    await user().click(within(row).getByRole('button', { name: 'Edit' }));
    const form = within(row).getByRole('form', { name: 'Edit transaction' });
    expect(within(form).getByLabelText('Description')).toHaveValue('Car loan');
    expect(within(form).getByLabelText('Amount')).toHaveValue('20');
    expect(within(form).getByLabelText('Type')).toHaveValue('debit');
    expect(within(form).getByLabelText('Category')).toHaveValue('c1');
    expect(within(form).getByLabelText('Account')).toHaveValue('a1');
    expect(within(form).getByLabelText('Date')).toHaveValue('2026-11-16');
    expect(within(form).getByLabelText('Notes')).toHaveValue('Bank: ACME');
  });

  it('the edit form offers no empty Category or Account the API would refuse', async () => {
    mockApi({ occurrences: [carLoan()] });
    renderPage();
    const row = await openDetails('Car loan');
    await user().click(within(row).getByRole('button', { name: 'Edit' }));
    const form = within(row).getByRole('form', { name: 'Edit transaction' });
    expect(within(form).getByRole('option', { name: 'Uncategorized' })).toBeDisabled();
    expect(within(form).getByRole('option', { name: 'Unassigned' })).toBeDisabled();
  });

  it('TD31 the form says what a change reaches', async () => {
    mockApi({ occurrences: [condo(), dentist()] });
    renderPage();
    const oneOff = await openDetails('Dentist');
    await user().click(within(oneOff).getByRole('button', { name: 'Edit' }));
    expect(
      within(oneOff).getByText(/This change applies to this occurrence only\./)
    ).toBeInTheDocument();
    expect(within(oneOff).queryByText(/Notes apply to every occurrence/)).toBeNull();

    const series = await openDetails('Condo fees');
    await user().click(within(series).getByRole('button', { name: 'Edit' }));
    expect(
      within(series).getByText(
        'This change applies to this occurrence and every later one. Notes apply to every occurrence of this series.'
      )
    ).toBeInTheDocument();
  });

  it('TD32 Save sends only the changed fields and refreshes', async () => {
    const api = mockApi({ occurrences: [carLoan()] });
    const sent = writeRoutes(api);
    renderPage();
    const row = await openDetails('Car loan');
    await user().click(within(row).getByRole('button', { name: 'Edit' }));
    const amount = within(row).getByLabelText('Amount');
    await user().clear(amount);
    await user().type(amount, '25');
    const before = api.requests.filter(
      (r) => r.method === 'GET' && r.url.startsWith('/transactions')
    ).length;
    await user().click(within(row).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(row).queryByRole('form')).toBeNull());
    expect(sent).toEqual([
      { method: 'PATCH', url: '/transactions/loan/occurrences/2026-11-16', body: { amount: '25' } },
    ]);
    await waitFor(() => {
      const after = api.requests.filter(
        (r) => r.method === 'GET' && r.url.startsWith('/transactions')
      );
      expect(after.length).toBeGreaterThanOrEqual(before + 2);
      expect(after.slice(before).some((r) => r.url.startsWith('/transactions/balance'))).toBe(true);
    });
  });

  it('TD32 a refused save shows the API detail and keeps the form', async () => {
    const api = mockApi({ occurrences: [carLoan()] });
    writeRoutes(api, () =>
      HttpResponse.json({ detail: 'amount must be greater than zero' }, { status: 400 })
    );
    renderPage();
    const row = await openDetails('Car loan');
    await user().click(within(row).getByRole('button', { name: 'Edit' }));
    const amount = within(row).getByLabelText('Amount');
    await user().clear(amount);
    await user().type(amount, '0');
    await user().click(within(row).getByRole('button', { name: 'Save' }));
    expect(await within(row).findByText('amount must be greater than zero')).toBeInTheDocument();
    expect(within(row).getByRole('form', { name: 'Edit transaction' })).toBeInTheDocument();
    expect(within(row).getByLabelText('Amount')).toHaveValue('0');
  });

  it('TD33 Delete asks first and removes the one-off', async () => {
    const api = mockApi({ occurrences: [dentist()] });
    const sent = writeRoutes(api);
    renderPage();
    const row = await openDetails('Dentist');
    await user().click(within(row).getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('Delete this transaction? This cannot be undone.')
    ).toBeInTheDocument();
    await user().click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('No transactions this month')).toBeInTheDocument();
    expect(sent).toEqual([
      { method: 'DELETE', url: '/transactions/dentist/occurrences/2026-11-20', body: undefined },
    ]);
  });

  it('TD33 Cancel keeps the one-off', async () => {
    const api = mockApi({ occurrences: [dentist()] });
    const sent = writeRoutes(api);
    renderPage();
    const row = await openDetails('Dentist');
    await user().click(within(row).getByRole('button', { name: 'Delete' }));
    await user().click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([]);
    expect(row).toBeInTheDocument();
    expect(within(row).getByLabelText('Transaction details')).toBeInTheDocument();
  });

  it('TD34 End series from here asks first and ends the series', async () => {
    const api = mockApi({ occurrences: [condo()] });
    const sent = writeRoutes(api);
    renderPage();
    const row = await openDetails('Condo fees');
    expect(within(row).queryByRole('button', { name: 'Delete' })).toBeNull();
    await user().click(within(row).getByRole('button', { name: 'End series from here' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        'End this series from 2027-01-05? This occurrence and every later one will be removed.'
      )
    ).toBeInTheDocument();
    await user().click(within(dialog).getByRole('button', { name: 'End series' }));
    expect(await screen.findByText('No transactions this month')).toBeInTheDocument();
    expect(sent).toEqual([
      { method: 'DELETE', url: '/transactions/condo/occurrences/2027-01-05', body: undefined },
    ]);
  });

  it('TD34 Cancel keeps the series', async () => {
    const api = mockApi({ occurrences: [condo()] });
    const sent = writeRoutes(api);
    renderPage();
    const row = await openDetails('Condo fees');
    await user().click(within(row).getByRole('button', { name: 'End series from here' }));
    await user().click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(sent).toEqual([]);
    expect(row).toBeInTheDocument();
    expect(within(row).getByLabelText('Transaction details')).toBeInTheDocument();
  });

  it('TD35 Quick Add sends the notes', async () => {
    const api = mockApi();
    server.use(
      http.post('/transactions', async ({ request }) => {
        api.requests.push({
          method: 'POST',
          url: '/transactions',
          authorization: null,
          body: await request.clone().json(),
        });
        return HttpResponse.json({}, { status: 201 });
      })
    );
    renderPage();
    const form = await screen.findByRole('form', { name: 'Quick add transaction' });
    await user().type(within(form).getByLabelText('Description'), 'Sofa');
    await user().type(within(form).getByLabelText('Amount'), '300');
    await user().selectOptions(within(form).getByLabelText('Category'), 'c1');
    await user().selectOptions(within(form).getByLabelText('Account'), 'a1');
    await user().click(within(form).getByRole('button', { name: 'More details' }));
    await user().type(within(form).getByLabelText('Notes'), 'Line one{Enter}Line two');
    await user().click(within(form).getByRole('button', { name: 'Add transaction' }));
    await waitFor(() =>
      expect(api.requests.find((r) => r.method === 'POST')?.body).toMatchObject({
        description: 'Sofa',
        notes: 'Line one\nLine two',
      })
    );
  });

  it('TD36 the Recurring marker follows series', async () => {
    mockApi({
      occurrences: [
        condo(),
        occ({
          transactionId: 'sofa-10',
          description: 'Sofa',
          instalment: { number: 10, total: 12 },
          status: 'settled',
          series: false,
        }),
      ],
    });
    renderPage();
    const series = (await screen.findByText('Condo fees')).closest('li') as HTMLElement;
    const former = screen.getByText('Sofa').closest('li') as HTMLElement;
    expect(within(series).getByLabelText('Recurring')).toBeInTheDocument();
    expect(within(former).queryByLabelText('Recurring')).toBeNull();
  });

  it('TD37 notes keep their line breaks', async () => {
    mockApi({ occurrences: [occ({ description: 'Sofa', notes: 'Line one\nLine two' })] });
    renderPage();
    const row = await openDetails('Sofa');
    const notes = within(row)
      .getAllByText((_, el) => el?.tagName === 'DD' && el.textContent === 'Line one\nLine two')
      .at(0) as HTMLElement;
    expect(notes).toHaveClass('whitespace-pre-line');
  });
});
