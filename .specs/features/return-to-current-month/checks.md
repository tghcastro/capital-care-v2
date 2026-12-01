# Return to the Current Month checks

Build: `pnpm type-check`; `pnpm lint`; `pnpm build`
Run web: `npx vitest run --project web --reporter=verbose apps/web/src/routes/__test__`
Plan: `.specs/features/return-to-current-month/plan.md`

7 checks in 1 slice · 0 one-way doors · 0 open

The page tests (`apps/web/src/routes/__test__/currentMonth.test.tsx`) render the real
`TransactionsPage` with Testing Library, fake the device's clock with Vitest, perform each gesture
and read the requests the page sent to MSW. Test titles carry `CM<n>`, the number of the check they
prove.

## Checks

### S1 - One click back to the current month

**C1** - The month navigation bar (the card holding "Previous month" and "Next month") holds a button named "Current month" (AC 1)
Proof: run web | ✓ TransactionsPage current month > CM1 the month navigation bar has a Current month button

**C2** - Today 26 November 2026, page moved to March 2027 with the selectors: one click on "Current month" requests `/transactions?month=2026-11` and `/transactions/balance?month=2026-11`, and the selectors show "November" and "2026"; from May 2025 the click also requests `month=2026-11` (AC 2)
Proof: run web | ✓ TransactionsPage current month > CM2 from March 2027 one click shows November 2026 in the list, balances and selectors
Proof: run web | ✓ TransactionsPage current month > CM2 from May 2025 one click shows November 2026

**C3** - With category "Food" and account "Checking" selected and the page on March 2027, one click on "Current month" requests list and balance with `month=2026-11`, `category=c1` and `account=a1`, and both panel buttons stay pressed (AC 3)
Proof: run web | ✓ TransactionsPage current month > CM3 keeps the category and account filters

**C4** - Opened on 26 November 2026, "Current month" is disabled and clicking it sends no request; after "Next month" it is enabled; after "Previous month" back to November it is disabled again (AC 4)
Proof: run web | ✓ TransactionsPage current month > CM4 disabled on the current month and enabled on another month

**C5** - Opened on 30 November 2026 23:59:30 showing November, "Current month" is disabled; when the local clock passes midnight into 1 December 2026 it becomes enabled without any other action, and one click requests `month=2026-12` and the selectors show "December" and "2026" (AC 5)
Proof: run web | ✓ TransactionsPage current month > CM5 after midnight into December the button is enabled and shows December

**C6** - With the clock moved into 1 December 2026 while no timer ran (a device waking from sleep), the page becoming visible again enables "Current month" (AC 5)
Proof: run web | ✓ TransactionsPage current month > CM6 becoming visible after the month changed enables the button

**C7** - "Previous month", "Next month" and the month and year selectors still change the requested month (AC 6)
Proof: run web | ✓ TransactionsPage > Next month and Previous month buttons change the month
Proof: run web | ✓ TransactionsPage > loads the month picked in the date filter

## Coverage

| Set (size) | Member -> proof | Unproven |
| --- | --- | --- |
| PRD journey states (4) | another month shown C2 · filters active C3 · current month shown C4 · page open past month end C5, C6 | - |
| page controls added (1) | "Current month" C1, C2, C4 | - |
| readers of the month (3) | list C2 · balances C2 · month and year selectors C2, C5 | - |
| filters kept (2) | category C3 · account C3 | - |
| triggers that refresh the current month (2) | local midnight timer C5 · page visible again C6 | - |
| existing month controls (4) | previous C7 · next C7 · month selector C7 · year selector C7 | - |

## Swept

- validation: n/a - the control takes no input
- failure modes: existing - a failed list or balance load shows the API detail and "Try again" (TransactionsPage tests); the button only changes the month
- idempotency: C4 - disabled on the current month, so a second click sends nothing
- authorization: existing - the list and balance routes resolve the acting user; nothing new is called
- concurrency: n/a - the click sets page state; the queries already key on the month
- data lifecycle: n/a - nothing is stored
- dependency failure: n/a - the device clock is the only input
- state transitions: C2, C4, C5, C6
- observability: n/a - a page control; no logging requirement

## Handoff

- **Settled mid-build:** none
- **Dispatched:** Verifier at `182f5a1` - returned, PASS, no findings (no screens sub-agent: no criterion cites a capture)
- **Boundary:** C1-C7 green at the build commit (`pnpm exec vitest run --project web apps/web/src/routes/__test__/currentMonth.test.tsx`: 7 passed); type-check, lint and build green
- **Abandoned:** a single `setTimeout` to the first day of the next month - a month can be longer than the 2^31 ms (about 24.8 days) a browser timer can wait, so the hook waits for the next local midnight and checks again
- **Walked:** not done - starting the API and a browser on this runner needs permissions the Ship run does not have. No capture binds this screen, so no picture is owed; every gesture (Current month from another month, with filters, while disabled, past midnight, after the page becomes visible) is performed by the Testing Library tests of C1-C6 on the real `TransactionsPage`. The owner reaches the control as the "Current month" button after the "›" (Next month) button in the month bar at the top of the transactions page.
