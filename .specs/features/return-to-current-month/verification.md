# Return to the Current Month verification

**Verdict**: PASS
**Proofs**: `proofs.md` at 182f5a1
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `currentMonth.test.tsx` `CM1 the month navigation bar has a Current month button` | yes - finds the button inside the parent of "Previous month", the same element that holds "Next month" and the Month selector |
| C2 | `currentMonth.test.tsx` `CM2 from March 2027 one click shows November 2026 in the list, balances and selectors`; `CM2 from May 2025 one click shows November 2026` | yes - asserts the exact list and balance URLs sent after the click (`month=2026-11`) and the selected "November" / "2026" |
| C3 | `currentMonth.test.tsx` `CM3 keeps the category and account filters` | yes - compares `month`, `category` and `account` params of both the list and balance requests, and `aria-pressed="true"` on Food and Checking |
| C4 | `currentMonth.test.tsx` `CM4 disabled on the current month and enabled on another month` | yes - `toBeDisabled()` / `toBeEnabled()` / `toBeDisabled()` across open, Next, Previous; would fail if the button were never disabled |
| C5 | `currentMonth.test.tsx` `CM5 after midnight into December the button is enabled and shows December` | yes - the only thing that can enable the button is the hook's midnight timer (31 s = 30 s to midnight + 1 s margin, advanced exactly); a hook that never refreshed leaves it disabled; then asserts `month=2026-12` and "December" / "2026" |
| C6 | `currentMonth.test.tsx` `CM6 becoming visible after the month changed enables the button` | yes - timers are real and the midnight timer is about 10 h away, so only the `visibilitychange` handler can enable the button; a hook without it fails the `waitFor` |
| C7 | `TransactionsPage.test.tsx` `Next month and Previous month buttons change the month`; `loads the month picked in the date filter` | yes - exact month URLs after Next (2026-12) and two Previous (2026-10), and after Month=March plus Year=2025 (2025-03); a broken Month or Year selector would yield another month |

## Findings

None - probed with throwaway tests at 182f5a1 (all passed, file deleted): the year boundary (31 December 2026 23:59:30 -> 1 January 2027 enables the button, the click requests `month=2027-01` and the selectors show "January" / "2027"); a midnight inside a month (15 -> 16 November keeps `2026-11`, the timer re-arms with exactly one pending, and daily timers roll it to `2026-12`); unmount clears the timer (`vi.getTimerCount()` 0) and removes the same `visibilitychange` handler; a `visibilitychange` while `hidden` does not refresh and a `visible` one does; each test judged against its claim being false (CM4 never-disabled, CM5/CM6 never-refreshed).
