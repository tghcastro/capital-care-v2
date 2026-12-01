import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, occ, renderPage } from './testkit';

// Component: the page's "Current month" control, with the device clock faked by Vitest and the API
// answered by MSW. "Current month" is the month of the device's local date (plan AC 1-6).

afterEach(() => {
  vi.useRealTimers();
});

/** Fakes only the clock: timers stay real, so Testing Library's waits work as usual. */
function today(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
}

const user = () => userEvent.setup();

function currentMonthButton() {
  return screen.getByRole('button', { name: 'Current month' });
}

function selected(label: 'Month' | 'Year'): string {
  const select = screen.getByLabelText(label) as HTMLSelectElement;
  return select.selectedOptions[0]?.textContent ?? '';
}

function urls(requests: { url: string }[], prefix: string): string[] {
  return requests.filter((r) => r.url.startsWith(prefix)).map((r) => r.url);
}

async function showMonth(month: string, year: string) {
  await user().selectOptions(screen.getByLabelText('Year'), year);
  await user().selectOptions(screen.getByLabelText('Month'), month);
}

describe('TransactionsPage current month', () => {
  it('CM1 the month navigation bar has a Current month button', async () => {
    today('2026-11-26T12:00:00');
    mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    const bar = screen.getByRole('button', { name: 'Previous month' }).parentElement as HTMLElement;
    expect(within(bar).getByRole('button', { name: 'Next month' })).toBeInTheDocument();
    expect(within(bar).getByLabelText('Month')).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Current month' })).toBeInTheDocument();
  });

  it('CM2 from March 2027 one click shows November 2026 in the list, balances and selectors', async () => {
    today('2026-11-26T12:00:00');
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    await showMonth('March', '2027');
    await waitFor(() =>
      expect(urls(api.requests, '/transactions?').at(-1)).toBe('/transactions?month=2027-03')
    );
    expect(selected('Month')).toBe('March');
    expect(selected('Year')).toBe('2027');

    const before = api.requests.length;
    await user().click(currentMonthButton());

    await waitFor(() => {
      const after = api.requests.slice(before);
      expect(urls(after, '/transactions?')).toEqual(['/transactions?month=2026-11']);
      expect(urls(after, '/transactions/balance')).toEqual(['/transactions/balance?month=2026-11']);
    });
    expect(selected('Month')).toBe('November');
    expect(selected('Year')).toBe('2026');
    expect(await screen.findByText('Groceries')).toBeInTheDocument();
  });

  it('CM2 from May 2025 one click shows November 2026', async () => {
    today('2026-11-26T12:00:00');
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    await showMonth('May', '2025');
    await waitFor(() =>
      expect(urls(api.requests, '/transactions?').at(-1)).toBe('/transactions?month=2025-05')
    );

    await user().click(currentMonthButton());

    await waitFor(() =>
      expect(urls(api.requests, '/transactions?').at(-1)).toBe('/transactions?month=2026-11')
    );
    expect(selected('Month')).toBe('November');
    expect(selected('Year')).toBe('2026');
  });

  it('CM3 keeps the category and account filters', async () => {
    today('2026-11-26T12:00:00');
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    const categoriesPanel = screen.getByRole('region', { name: 'Categories' });
    const accountsPanel = screen.getByRole('region', { name: 'Accounts' });
    await user().click(await within(categoriesPanel).findByRole('button', { name: 'Food' }));
    await user().click(within(accountsPanel).getByRole('button', { name: 'Checking' }));
    await showMonth('March', '2027');
    await waitFor(() =>
      expect(urls(api.requests, '/transactions?').at(-1)).toBe(
        '/transactions?month=2027-03&category=c1&account=a1'
      )
    );

    await user().click(currentMonthButton());

    const params = (url: string) => {
      const search = new URL(url, 'http://x').searchParams;
      return {
        month: search.getAll('month'),
        category: search.getAll('category'),
        account: search.getAll('account'),
      };
    };
    const expected = { month: ['2026-11'], category: ['c1'], account: ['a1'] };
    await waitFor(() => {
      expect(params(urls(api.requests, '/transactions?').at(-1) ?? '')).toEqual(expected);
      expect(params(urls(api.requests, '/transactions/balance').at(-1) ?? '')).toEqual(expected);
    });
    expect(within(categoriesPanel).getByRole('button', { name: 'Food' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(within(accountsPanel).getByRole('button', { name: 'Checking' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('CM4 disabled on the current month and enabled on another month', async () => {
    today('2026-11-26T12:00:00');
    const api = mockApi({ occurrences: [occ()] });
    renderPage();
    await screen.findByText('Groceries');
    expect(currentMonthButton()).toBeDisabled();

    const before = api.requests.length;
    fireEvent.click(currentMonthButton());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.requests.length).toBe(before);
    expect(selected('Month')).toBe('November');

    await user().click(screen.getByRole('button', { name: 'Next month' }));
    expect(selected('Month')).toBe('December');
    expect(currentMonthButton()).toBeEnabled();

    await user().click(screen.getByRole('button', { name: 'Previous month' }));
    expect(selected('Month')).toBe('November');
    expect(currentMonthButton()).toBeDisabled();
  });

  it('CM5 after midnight into December the button is enabled and shows December', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      now: new Date('2026-11-30T23:59:30'),
      shouldAdvanceTime: true,
    });
    const api = mockApi({ occurrences: [occ({ date: '2026-11-30' })] });
    renderPage();
    await screen.findByText('Groceries');
    expect(selected('Month')).toBe('November');
    expect(currentMonthButton()).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });

    expect(new Date().getDate()).toBe(1);
    expect(selected('Month')).toBe('November');
    expect(currentMonthButton()).toBeEnabled();

    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    await u.click(currentMonthButton());
    await waitFor(() =>
      expect(urls(api.requests, '/transactions?').at(-1)).toBe('/transactions?month=2026-12')
    );
    expect(selected('Month')).toBe('December');
    expect(selected('Year')).toBe('2026');
    expect(currentMonthButton()).toBeDisabled();
  });

  it('CM6 becoming visible after the month changed enables the button', async () => {
    today('2026-11-30T22:00:00');
    mockApi({ occurrences: [occ({ date: '2026-11-30' })] });
    renderPage();
    await screen.findByText('Groceries');
    expect(currentMonthButton()).toBeDisabled();

    // The device slept through midnight: the clock moved and no timer has fired yet.
    vi.setSystemTime(new Date('2026-12-01T08:00:00'));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => expect(currentMonthButton()).toBeEnabled());
    expect(selected('Month')).toBe('November');
  });
});
