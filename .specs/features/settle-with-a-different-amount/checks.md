# Settle With a Different Amount checks

Build: `pnpm type-check`; `pnpm lint`; `pnpm build`
Run node: `npx vitest run --project node --reporter=verbose`
Run web: `npx vitest run --project web --reporter=verbose`
Plan: `.specs/features/settle-with-a-different-amount/plan.md`

16 checks in 2 slices · 0 one-way doors · 0 open

The page tests (`apps/web/src/routes/__test__/TransactionsPage.test.tsx`) perform each gesture with Testing Library against MSW and read the request body the page sent. The API tests (`apps/api/test/settle-with-a-different-amount.component.test.ts`) drive the real API on a disposable database through the PRD's electricity example. Test titles carry `SD<n>`, the number of the check they prove.

## Checks

### S1 - Settle at a different amount on the page

**C1** - Clicking "Mark as settled" on a forecast row sends `PUT .../settlement` with body `{}` and opens no "Settled amount" field (AC 1)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD1 one click settles with no amount and opens no amount entry

**C2** - Using "Settle with a different amount" on a forecast row shows a "Settled amount" field holding the forecast amount, with "Confirm" and "Cancel" buttons; forecast `60` shows `60`, forecast `100.35` shows `100.35` (AC 2)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD2 opens the Settled amount field filled with the forecast amount 60
Proof: run web | ✓ TransactionsPage settle with a different amount > SD2 opens the Settled amount field filled with the forecast amount 100.35

**C3** - "Confirm" with the field unchanged sends `{ "amount": "60" }` for a forecast of 60 and closes the entry (AC 3)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD3 Confirm without a change settles with the forecast amount and closes the entry

**C4** - Changing 60 to 72.35 and using "Confirm" sends `{ "amount": "72.35" }` and the row then shows `-72.35` with "Mark as unsettled" (AC 4)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD4 Confirm with 72.35 settles with 72.35 and shows the row settled at -72.35

**C5** - "Confirm" with `0` shows "amount must be greater than zero"; with `-5`, empty, `abc`, `12.34567` or `1234567890123` shows "amount must be a decimal with at most 12 integer digits and 4 decimals"; in each case no settle request is sent and the field stays open. `999999999999.9999` is sent (AC 5)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD5 rejects "0" with "amount must be greater than zero" and sends nothing
Proof: run web | ✓ TransactionsPage settle with a different amount > SD5 rejects "-5" with "amount must be a decimal with at most 12 integer digits and 4 decimals" and sends nothing
Proof: run web | ✓ TransactionsPage settle with a different amount > SD5 rejects "" with "amount must be a decimal with at most 12 integer digits and 4 decimals" and sends nothing
Proof: run web | ✓ TransactionsPage settle with a different amount > SD5 rejects "abc" with "amount must be a decimal with at most 12 integer digits and 4 decimals" and sends nothing
Proof: run web | ✓ TransactionsPage settle with a different amount > SD5 rejects "12.34567" with "amount must be a decimal with at most 12 integer digits and 4 decimals" and sends nothing
Proof: run web | ✓ TransactionsPage settle with a different amount > SD5 rejects "1234567890123" with "amount must be a decimal with at most 12 integer digits and 4 decimals" and sends nothing
Proof: run web | ✓ TransactionsPage settle with a different amount > SD5 accepts 999999999999.9999

**C6** - "Cancel" closes the "Settled amount" field, sends no settle request, and the row still shows "Mark as settled" and `-60` (AC 6)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD6 Cancel closes the entry, sends nothing and keeps the forecast

**C7** - When the API answers 409 with detail "Already settled", the page shows "Already settled" and the row still shows "Mark as settled" (AC 7)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD7 shows the API message and keeps the forecast when the settlement is rejected

**C8** - A settled row shows no "Settle with a different amount" control; a forecast row beside it does (AC 8)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD8 a settled occurrence offers no different amount

### S2 - The settled amount drives the occurrence and the balances

**C9** - Monthly debit of 60.00 from 2026-12-05, December settled with `72.35`: `GET /transactions?month=2026-12` lists it with amount `72.35` and status `settled`, and `2027-01` lists amount `60` and status `forecast` (AC 9)
Proof: run node | ✓ Settle with a different amount > SD9 December settled at 72.35 lists 72.35 and January keeps 60

**C10** - With December settled at 72.35, `GET /transactions/balance?month=2026-12` returns day balance `-72.35`, debits `72.35`, net `-72.35`, final `-72.35`; `2027-01` returns debits `60` and final `-132.35` (AC 10)
Proof: run node | ✓ Settle with a different amount > SD10 the balance uses 72.35 in December and carries it into January

**C11** - Deleting the December settlement lists December as `forecast` with amount `60` and December's final balance as `-60` (AC 11)
Proof: run node | ✓ Settle with a different amount > SD11 undoing the December settlement brings back 60 and its balance

**C12** - Settle with amount `0`, `-1`, `1.12345` or `1234567890123` answers `400` and December stays `forecast` with amount `60`; `999999999999.9999` answers `200` and is listed with that amount (AC 12)
Proof: run node | ✓ Settle with a different amount > SD12 rejects amount 0 with 400 and keeps the forecast
Proof: run node | ✓ Settle with a different amount > SD12 rejects amount -1 with 400 and keeps the forecast
Proof: run node | ✓ Settle with a different amount > SD12 rejects amount 1.12345 with 400 and keeps the forecast
Proof: run node | ✓ Settle with a different amount > SD12 rejects amount 1234567890123 with 400 and keeps the forecast
Proof: run node | ✓ Settle with a different amount > SD12 accepts amount 999999999999.9999

**C13** - Settle with body `{}` lists December settled with amount `60` (AC 13)
Proof: run node | ✓ Settle with a different amount > SD13 a settlement with no amount uses the forecast amount

### Appended after verification

**C14** - Settle with an amount that is not a decimal string (the JSON number `72.35`, `"abc"`, `"72,35"`) answers `400` and December stays `forecast` with amount `60` (AC 12)
Proof: run node | ✓ Settle with a different amount > SD14 rejects amount the JSON number 72.35 with 400 and keeps the forecast
Proof: run node | ✓ Settle with a different amount > SD14 rejects amount "abc" with 400 and keeps the forecast
Proof: run node | ✓ Settle with a different amount > SD14 rejects amount "72,35" with 400 and keeps the forecast

**C15** - With the entry open on one row and `72.35` typed, a one-click settle on another row leaves the entry open holding `72.35`: only that occurrence's own "Confirm" or "Cancel" closes it (AC 3, AC 6)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD15 settling another row keeps the open entry and its typed amount

**C16** - While a settle request from "Confirm" is pending, "Confirm" is disabled and a second click sends no second request (AC 4)
Proof: run web | ✓ TransactionsPage settle with a different amount > SD16 Confirm sends one settle request while the first is pending

## Coverage

| Set (size) | Member -> proof | Unproven |
| --- | --- | --- |
| PRD journey states (9) | one click at forecast C1 · start different amount C2 · confirm unchanged C3 · confirm different C4 · invalid amount C5, C12 · cancel C6 · balances C10 · recurring example C9 · undo C11 | - |
| page controls added (3) | "Settle with a different amount" C2, C8 · "Confirm" C3, C4, C5 · "Cancel" C6 | - |
| amount rule, page (7 examples) | `0` C5 · `-5` C5 · empty C5 · `abc` C5 · `12.34567` C5 · `1234567890123` C5 · `999999999999.9999` C5 | - |
| amount rule, API (8 examples) | `0` C12 · `-1` C12 · `1.12345` C12 · `1234567890123` C12 · `999999999999.9999` C12 · number `72.35` C14 · `"abc"` C14 · `"72,35"` C14 | - |
| `PUT .../settlement` statuses used (3) | 200 C9, C12, C13 · 400 C12 · 409 C7 (page) | - |
| balance figures (5) | day balance C10 · debits C10 · net C10 · final C10, C11 · carry-over C10 | - |
| readers of the settled amount (2) | month list C9 · balance C10 | - |

## Swept

- validation: C5, C12, C14
- failure modes: C7
- idempotency: existing - settling an already settled occurrence answers 409 (`TransactionService.settle`), and the control is not offered on a settled row (C8)
- authorization: existing - the settle route resolves the acting user and an occurrence of another user answers 404 (transactions component tests)
- concurrency: C16 - Confirm is disabled while its request is pending; the 409 guard above covers a double settle
- data lifecycle: C9, C11 - the entered amount comes back unchanged and undo restores the forecast
- dependency failure: C7
- state transitions: C1, C3, C4, C6, C8, C11, C15
- observability: n/a - no logging requirement; settle writes no log record today

## Handoff

- **Settled mid-build:** none
- **Dispatched:** Verifier at `80d3d01` - returned, 3 findings (no screens sub-agent: no criterion cites a capture)
- **Boundary:** C1-C13 green at `80d3d01`
- **Abandoned:** none
- **Walked:** not done - starting the API on this runner needs a permission the Ship run does not have. No capture binds this screen, so no picture is owed; every gesture (one click, open the entry, Confirm, Cancel, invalid amount, API rejection) is performed by the Testing Library tests of C1-C8 on the real `TransactionsPage`. The owner reaches the entry with the ± button beside "Mark as settled" on a forecast row.
