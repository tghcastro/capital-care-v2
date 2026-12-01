# Return to the Current Month

**Approved**: 2026-12-01 - policy: AP-1 - PRD `.prd/return-to-current-month.md` confirmed by tghcastro 2026-11-30; Landing has no one-way door; no open question (the issue's "scroll to today's date?" question is answered by the PRD's Out list: only the month changes); no scope added or removed, no new STATE.md decision (the PRD places "current month" on the page, not the server, so AD-006 is not touched), no Differences from the source

## Problem

After looking at a past or future month on the transactions page, the owner has to click
"previous" or "next" once per month, or change both the month and the year selectors, to get back
to the month they are living in. The owner's example: from March 2027 back to November 2026 takes
four clicks or two selections. There is no count of how often this happens.

When this ships, the owner gets back to the current month - the month of the device's local date -
in one click from any month, with the filters they had set kept.

## Shape

Reuses the page's existing month state, `monthOf` (local time) and the existing list and balance
queries, which already refetch when the month changes and already carry the filters. The one rule
this adds - which month is "current" and whether the control can be used - is a usability rule of
the page (PRD Out: no notion of current month on the server), so it runs in `apps/web` and is
proven by component tests on the real `TransactionsPage` with the API answered by MSW.

1. the page renders -> `useCurrentMonth` (new) - gives `monthOf(new Date())` and gives it again when the local date reaches the next day (a timer to the next local midnight) or the page becomes visible again
2. owner clicks "Current month" -> `TransactionsPage` (exists) - sets its month state to the current month; the control is disabled while the shown month is the current month
3. out: `GET /transactions?month=` and `GET /transactions/balance?month=` with the same `category` and `account` params; the month and year selectors show the new month

```mermaid
sequenceDiagram
    participant H as useCurrentMonth
    participant P as TransactionsPage
    participant A as API (exists)
    H-->>P: 1. current month (again at local midnight or when visible)
    P->>P: 2. "Current month" sets month, disabled when month = current
    P->>A: 3. GET /transactions and /transactions/balance, same filters
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | nothing - "current month" is page state, never sent or stored |
| stored data | nothing to migrate |
| readers | the transactions list, the balances and summary, the month and year selectors - all already follow the page's month state |

Data: none - the page only changes which month it asks for.

```mermaid
stateDiagram-v2
    [*] --> ShowingCurrent : page opens on the current month
    ShowingCurrent --> ShowingOther : previous, next, month or year selector
    ShowingOther --> ShowingCurrent : "Current month"
    ShowingOther --> ShowingCurrent : a selector lands on the current month
    ShowingCurrent --> ShowingOther : the local date passes into the next month
```

## Surface

None - nothing consumed outside changes. The page calls the same two routes with a different
`month`.

## Landing

None - one button and a hook in the web client; removing them is a refactor. No schema, contract
or dependency.

- Nothing else in this change is hard to reverse

## Criteria

### S1: One click back to the current month (P1)

The owner returns to the month of the device's local date in one click, filters kept.

**Acceptance Criteria**

1. The transactions page SHALL show a button named "Current month" in the month navigation bar, beside the previous and next month buttons and the month and year selectors
2. WHEN the owner clicks "Current month" while another month is shown THEN the page SHALL show the month and year of the device's local date: the list and balances are requested with that month and the month and year selectors show it
   - today 26 November 2026, page on March 2027 → requests `month=2026-11`, selectors "November" and "2026"; today 26 November 2026, page on May 2025 → `month=2026-11`
3. WHILE category or account filters are active, WHEN the owner clicks "Current month" THEN the page SHALL request the current month with the same `category` and `account` params and keep those filters selected
4. WHILE the shown month is the current month the page SHALL show "Current month" disabled, and clicking it SHALL send no request
   - page opened on 26 November 2026 → disabled; after "Next month" → enabled; after "Previous month" back to November → disabled
5. WHEN the page stays open past the end of the month THEN "Current month" SHALL follow the device's local date at that moment: enabled again, and one click shows the new month
   - opened 30 November 2026 23:59:30 showing November, the local clock passes midnight into 1 December 2026 → enabled; click → requests `month=2026-12`
6. The previous and next month buttons and the month and year selectors SHALL work as before

## Out of scope

| Excluded | Why |
| --- | --- |
| Scrolling the list to today's date | PRD Out - decided by the owner on 2026-11-30: only the month changes |
| Any notion of "current month" on the server | PRD Out - a usability rule of the page, not a business rule |
| Changing which transactions and balances a month shows | PRD Unchanged |
| Moving the shown month by itself when the date changes | PRD Journey: the page still shows November on 1 December until the owner clicks |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Issue open question "Should the list also scroll to today's date?" | no - only the month changes | answered by the confirmed PRD's Out list: "decided by the owner on 2026-11-30: only the month changes" | y |
| Label of the control | "Current month", as text on the button | the issue and the PRD name it "Current month" | y |

**Open questions:** none - all resolved or logged above.

## Sources

- `.prd/return-to-current-month.md` - confirmed by tghcastro, 2026-11-30 - scope, journey states, the March 2027 example, the month rollover
- Linear CAP-26 - acceptance criteria and Agent notes (month state in `TransactionsPage.tsx`, starts from `monthOf(new Date())` in local time)
