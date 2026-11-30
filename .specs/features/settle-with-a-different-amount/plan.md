# Settle With a Different Amount

**Approved**: 2026-11-30 - policy: AP-1 - PRD confirmed by tghcastro 2026-11-30; Landing has no one-way door; no open question (the issue's single-click question is answered by the PRD's Unchanged list); no scope added or removed, no new STATE.md decision, no Differences from the source

## Problem

A bill can differ from its forecast: electricity is forecast at 60.00 and the December bill is
72.35. The transactions page always settles an occurrence at its forecast amount, so after settling
the page's balance no longer matches the real account. The owner then fixes the entry by hand or
lives with a balance that drifts, which gets in the way of the cutover goal (one full month on this
tool alone, each entry checked against the real account as it is settled). The PRD gives no usage
data; in the owner's judgment most entries settle at the forecast amount and a few each month do
not.

When this ships, the owner settles an occurrence at the amount actually paid or received, from the
transactions page, and the balances show that amount; settling at the forecast amount stays one
click.

## Shape

Reuses the existing settle route, which already takes an optional `amount` and stores it on that
occurrence's settlement only, the existing balance computation, which already reads a settled
occurrence's own values, and the shared amount rules in `packages/shared`. The rules that change an
outcome (amount validation, which amount an occurrence and a balance use, what undo restores) run in
the API (`modules/ledger`, AD-006) and are proven there by component tests; the page validates with
the same shared schema only to keep the entry open with a message before any request.

1. owner uses "Settle with a different amount" on a forecast row -> `TransactionsPage` (exists) - opens the amount entry filled with the occurrence's forecast amount
2. owner confirms -> `settleSchema` (new, in `packages/shared`) - validates the amount; invalid keeps the entry open with the message and sends nothing
3. `createApiClient` (exists) - `settle(id, date, amount)` sends - `PUT /transactions/:id/occurrences/:date/settlement` with `{ amount }`
4. `TransactionService.settle` (exists) - persists `TransactionSettlement` for that date with the entered amount; other dates untouched
5. out: the page refetches `GET /transactions?month=` and `GET /transactions/balance?month=`; `TransactionService.listMonth` and `balance` (exist) read the settlement's amount for that date

```mermaid
sequenceDiagram
    participant P as TransactionsPage
    participant S as settleSchema
    participant C as createApiClient
    participant T as TransactionService
    P->>P: 1. open amount entry, filled with forecast
    P->>S: 2. validate amount
    P->>C: 3. settle(id, date, amount)
    C->>T: 4. PUT .../settlement { amount }
    T-->>P: 5. refetch month list and balance
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | nothing - a settlement already holds its own amount; the page now sends one |
| stored data | nothing to migrate - `transaction_settlement.amount` already exists and is filled today with the forecast amount |
| readers | the transactions list and `GET /transactions/balance` already read the settlement's amount; S2 proves it for an amount that differs from the forecast |

```mermaid
erDiagram
    Transaction ||--o{ TransactionSettlement : "settled on a date"
```

New: nothing - the page writes a value the existing settlement row already holds.

```mermaid
stateDiagram-v2
    [*] --> Forecast
    Forecast --> Settled : one-click settle (forecast amount)
    Forecast --> Entering : "Settle with a different amount"
    Entering --> Settled : Confirm with a valid amount
    Entering --> Entering : Confirm with an invalid amount
    Entering --> Forecast : Cancel
    Settled --> Forecast : one-click unsettle (forecast amount back)
```

## Surface

None - nothing consumed outside changes. `PUT /transactions/:id/occurrences/:date/settlement`
already takes the optional `amount`; the page starts sending it.

## Landing

None - no schema, contract or dependency changes; the UI control is reversible in a refactor.

- Nothing else in this change is hard to reverse

## Criteria

### S1: Settle at a different amount on the page (P1)

The owner enters the real amount when settling a forecast occurrence, or keeps the one-click settle.

**Acceptance Criteria**

1. WHEN the owner clicks "Mark as settled" on a forecast occurrence THEN the page SHALL settle it with no amount sent and no amount entry opened, so the API keeps the forecast amount
2. WHEN the owner uses "Settle with a different amount" on a forecast occurrence THEN the page SHALL show an amount field labelled "Settled amount" filled with that occurrence's forecast amount, with "Confirm" and "Cancel"
   - forecast 60 → field shows `60`; forecast 100.35 → field shows `100.35`
3. WHEN the owner uses "Confirm" without changing the amount THEN the page SHALL settle the occurrence with the forecast amount and close the entry
4. WHEN the owner changes the amount and uses "Confirm" THEN the page SHALL settle that occurrence with the entered amount and show the row as settled with that amount
   - 60 changed to 72.35 → request body `{ "amount": "72.35" }`, row shows `-72.35`
5. IF the entered amount is zero, negative, empty, not a number, or has more than 12 integer digits or more than 4 decimals THEN the page SHALL send nothing, keep the entry open and show the shared amount message next to the field
   - `0` → "amount must be greater than zero"; `-5` and `` and `abc` and `12.34567` and `1234567890123` → "amount must be a decimal with at most 12 integer digits and 4 decimals"; `999999999999.9999` → accepted
6. WHEN the owner uses "Cancel" THEN the page SHALL close the entry, send nothing and leave the occurrence a forecast with its amount unchanged
7. IF the API rejects the settlement THEN the page SHALL show the API's message and leave the occurrence a forecast
8. WHILE an occurrence is settled the page SHALL NOT offer "Settle with a different amount" for it

### S2: The settled amount drives the occurrence and the balances (P1)

The API stores the entered amount on that occurrence only, balances use it, and undo restores the forecast.

**Acceptance Criteria**

9. WHEN an occurrence of a monthly debit forecast at 60.00 is settled with amount 72.35 THEN the API SHALL list that occurrence with amount `72.35` and status `settled`, and the next month's occurrence with amount `60`
10. WHEN an occurrence is settled at a different amount THEN `GET /transactions/balance` SHALL use the settled amount in that month's day balance, `totals.debits` (or `totals.received`), `totals.net` and `totals.finalBalance`, and the next month SHALL carry that final balance over
    - monthly debit 60.00 from 2026-12-05, December settled at 72.35 → December debits `72.35`, net `-72.35`, final `-72.35`; January debits `60`, final `-132.35`
11. WHEN a settlement made at a different amount is undone THEN the API SHALL list the occurrence as `forecast` with its forecast amount and the balances SHALL use the forecast amount again
    - December unsettled → amount `60`, December final `-60`
12. IF the settle request carries an amount that is zero, negative, not a decimal string, or has more than 12 integer digits or more than 4 decimals THEN the API SHALL answer `400` and store no settlement
    - `0`, `-1`, `1.12345`, `1234567890123` → `400`, occurrence stays `forecast`; `999999999999.9999` → `200`
13. WHEN a settle request carries no amount THEN the API SHALL settle the occurrence at its forecast amount

## Out of scope

| Excluded | Why |
| --- | --- |
| Changing the forecast of future occurrences while settling | PRD Boundary: a different amount applies to that occurrence only; the owner edits the transaction to change the forecast |
| Changing date, description, Category or Account while settling | PRD Boundary: only the amount can differ |
| Settling several entries at once | PRD Boundary: not needed for the cutover |
| Automatic settling | PRD Unchanged: nothing is ever settled automatically |
| Editing a settled occurrence | PRD Unchanged: works as the Transactions PRD defines it |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Issue open question "Should settling with the forecast amount stay a single click?" | yes - one click, as today | answered by the confirmed PRD: "Settling at the forecast amount stays a single click" | y |
| How "walk away" ends an entry | only "Confirm" saves; "Cancel", changing month or leaving the page saves nothing | PRD Journey: "Cancel or walk away... Nothing is settled and nothing changes" | y |

**Open questions:** none - all resolved or logged above.

## Sources

- `.prd/settle-with-a-different-amount.md` - confirmed by tghcastro, 2026-11-30 - scope, journey states, the electricity example
- Linear CAP-10 - acceptance criteria and Agent notes (route already takes `amount`; the page calls `settle()` without it)
