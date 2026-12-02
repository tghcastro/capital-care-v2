# Transfers Between Accounts checks

Build: `pnpm type-check`; `pnpm lint`; `pnpm build`
Run node: `npx vitest run --project node --reporter=verbose`
Run web: `npx vitest run --project web --reporter=verbose`
Plan: `.specs/features/transfers-between-accounts/plan.md`

31 checks in 5 slices · 2 one-way doors · 0 open

The API tests (`apps/api/test/transfers-between-accounts.component.test.ts`) drive the real API on a disposable database through the plan's examples (accounts Bank and Cash; categories Income, Savings, Leisure; Salary 3,000.00, Restaurant 500.00, transfer "Cash for trip" 200.00 on 2027-03-10). The migration test (`modules/ledger/src/transaction/__test__/transfer.migration.test.ts`) runs migrations up to 0005, writes a transaction, then runs 0006. The backup test is in `modules/ledger/src/backup/__test__/backup.integration.test.ts`. The page tests (`apps/web/src/routes/__test__/Transfers.test.tsx`) perform each gesture with Testing Library against MSW and read what the page sent. Test titles carry `TR<n>`, the number of the check they prove.

## Checks

### S1 - Create a transfer

**C1** - Posting "Cash for trip" Bank → Cash 200.00 answers `201` with `kind: "transfer"`, `accountId` = Bank, `destinationAccountId` = Cash, and the month lists one `transactionId` only (AC 1)
Proof: run node | ✓ Transfers > TR1 creating a transfer returns kind transfer with both accounts as one transaction

**C2** - Bank → Bank on create answers `400` with `source and destination accounts must be different` and lists nothing; a transfer Bank → Cash patched to destination Bank answers `400` with the same message and still lists Bank → Cash (AC 2)
Proof: run node | ✓ Transfers > TR2 the same account on create is refused
Proof: run node | ✓ Transfers > TR2 editing a transfer to the same account is refused and leaves it unchanged

**C3** - A transfer without `destinationAccountId`, a transfer with `type`, and an entry with `destinationAccountId` each answer `400` and store nothing (AC 3)
Proof: run node | ✓ Transfers > TR3 a transfer without destination or with a type, and an entry with a destination, are refused

**C4** - A monthly transfer from 2027-03-10 lists both sides in March 2027, April 2027 and March 2030 (AC 4)
Proof: run node | ✓ Transfers > TR4 a monthly transfer lists both sides every month

**C5** - An instalment transfer 1 of 10 at 100.00 from 2027-03-10 lists both sides with amount `100` and instalment 1 of 10 in March 2027, 10 of 10 in December 2027, and nothing in January 2028 (AC 5)
Proof: run node | ✓ Transfers > TR5 an instalment transfer lists both sides for ten months and none after

**C6** - Choosing "Transfer" in quick-add hides the Receipt/Debit choice, shows "Destination account", and the request sent carries `kind: "transfer"`, `accountId` and `destinationAccountId` and no `type` (AC 6)
Proof: run web | ✓ Transfers page > TR6 choosing Transfer asks for a destination account and sends both accounts

**C7** - Choosing the same account as source and destination in quick-add sends no request and shows `source and destination accounts must be different` (AC 7)
Proof: run web | ✓ Transfers page > TR7 the same account in the form sends nothing and shows the message

### S2 - Both sides in the month list

**C8** - March 2027 lists two occurrences of "Cash for trip" with the same `transactionId`, date, description, category, amount `200` and status `forecast`: `debit` in Bank with `transfer: { side: "source", otherAccountId: Cash }` and `receipt` in Cash with `transfer: { side: "destination", otherAccountId: Bank }` (AC 8)
Proof: run node | ✓ Transfers > TR8 a transfer is listed as a source side and a destination side

**C9** - "Salary" is listed with `kind: "entry"`, `destinationAccountId: null` and `transfer: null` (AC 9)
Proof: run node | ✓ Transfers > TR9 a normal transaction is listed with kind entry and no transfer

**C10** - The page shows two rows for the transfer, one reading "Transfer to Cash" and one reading "Transfer from Bank" (AC 10)
Proof: run web | ✓ Transfers page > TR10 the page shows Transfer to and Transfer from as two rows

**C11** - With `account=Bank` the list holds only the Bank side; with `category=Savings` it holds both sides (AC 11)
Proof: run node | ✓ Transfers > TR11 an account filter lists only its side and a category filter lists both

### S3 - Totals and balances

**C12** - March 2027 without filters: received `3000`, debits `500`, net `2500`, final `2500`, days 2027-03-01 `3000`, 2027-03-10 `3000`, 2027-03-20 `2500` (AC 12)
Proof: run node | ✓ Transfers > TR12 without filters the totals leave the transfer out

**C13** - Bank: received `3000`, debits `200`, final `2800`; Cash: received `200`, debits `500`, final `-300`; April 2027 with Cash: final `-300` (AC 13)
Proof: run node | ✓ Transfers > TR13 a one-account filter counts its side and carries it over

**C14** - Bank and Cash selected: received `3200`, debits `700`, net `2500`, final `2500` (AC 14)
Proof: run node | ✓ Transfers > TR14 selecting both accounts counts each side as its type

**C15** - With `category=Savings`, `totals` is `null` and the days are 2027-03-10 `0` (AC 15)
Proof: run node | ✓ Transfers > TR15 a category filter starts at zero and hides the totals

### S4 - Every change applies to both sides

**C16** - Settling the transfer lists both sides `settled`; settling with `180` lists both sides with amount `180` and the Bank-filtered March final balance is `2820` (AC 16)
Proof: run node | ✓ Transfers > TR16 settling settles both sides, at the amount given

**C17** - Settling the April 2027 occurrence of a monthly transfer from 2027-03-10 lists both sides of April `settled` with `kind: "transfer"`, and both sides in May 2027 `forecast` with the destination account (AC 17)
Proof: run node | ✓ Transfers > TR17 settling an occurrence of a transfer series keeps the one-off and the later piece as transfers

**C18** - Undoing the settlement at `180` lists both sides `forecast` with amount `200` (AC 18)
Proof: run node | ✓ Transfers > TR18 undoing a settlement returns both sides to forecast

**C19** - Patching the one-off transfer with description "Trip money", amount `250`, category Leisure, destination Bank and source Cash lists both sides with those values (Cash `debit`, Bank `receipt`); patching the amount of the April occurrence of a monthly transfer to `300` lists March both sides `200`, April and May both sides `300`; moving the April occurrence of a monthly transfer to 2027-04-15 lists both sides on 2027-04-15 and 2027-05-15 (AC 19)
Proof: run node | ✓ Transfers > TR19 editing a one-off transfer changes both sides
Proof: run node | ✓ Transfers > TR19 editing an occurrence of a transfer series splits it and keeps both sides
Proof: run node | ✓ Transfers > TR19 moving an occurrence of a transfer series keeps both sides

**C20** - Ending a monthly transfer from 2027-05-10 lists both sides in March and April 2027 and neither in May or June 2027 (AC 20)
Proof: run node | ✓ Transfers > TR20 ending a transfer series removes both sides from that date

**C21** - Deleting the one-off transfer answers `204`, March lists neither side, and the Cash-filtered March final balance is `-500` (AC 21)
Proof: run node | ✓ Transfers > TR21 deleting a one-off transfer removes both sides

**C22** - Delete on a one-off transfer side opens "This transaction is a transfer between accounts. Both sides will be deleted. Do you want to continue?"; End series on a recurring transfer side opens "This transaction is a transfer between accounts. Both sides will be ended from this date. Do you want to continue?"; confirming sends one `DELETE /transactions/:id/occurrences/:date`; cancelling sends nothing (AC 22)
Proof: run web | ✓ Transfers page > TR22 Delete on a transfer asks the transfer confirmation and deletes on confirm
Proof: run web | ✓ Transfers page > TR22 End series on a transfer asks the transfer confirmation
Proof: run web | ✓ Transfers page > TR22 cancelling the transfer confirmation sends nothing

**C23** - The details of a transfer side show Type "Transfer", From "Bank" and To "Cash"; Edit offers "Account" and "Destination account" and no type; saving with destination Bank sends nothing and shows `source and destination accounts must be different`; saving destination changed to a third account sends `{ destinationAccountId }` only (AC 23)
Proof: run web | ✓ Transfers page > TR23 the details of a transfer show From and To
Proof: run web | ✓ Transfers page > TR23 editing a transfer offers the destination account and refuses the same account

**C24** - "Settle" on the Bank side sends one `PUT /transactions/<id>/occurrences/2027-03-10/settlement`, and after the refetch both rows show settled (AC 24)
Proof: run web | ✓ Transfers page > TR24 settling one side settles the transfer and both rows show it

### S5 - Deleted accounts and categories

**C25** - Deleting Cash leaves the destination side listed with `accountId: null`, `transfer.side: "destination"`, the Bank side with `otherAccountId: null`, and Bank's March final balance `2800`; deleting Bank instead leaves the source side with `accountId: null` and the Cash side with `otherAccountId: null` and Cash's final balance `-300` (AC 25)
Proof: run node | ✓ Transfers > TR25 deleting the destination account keeps both sides
Proof: run node | ✓ Transfers > TR25 deleting the source account keeps both sides

**C26** - A source side whose destination is gone shows "Transfer to No account"; a destination side whose source is gone shows "Transfer from No account" (AC 26)
Proof: run web | ✓ Transfers page > TR26 a side whose other account was deleted shows No account

**C27** - Deleting Savings lists both sides with `categoryId: null` (AC 27)
Proof: run node | ✓ Transfers > TR27 deleting the category keeps both sides with no category

**C28** - A database holding a transfer, backed up and restored, keeps `kind = 'transfer'` and the destination account on its revision (AC 28)
Proof: run node | ✓ backup integration > TR28 a backup and restore keeps a transfer

**C29** - Migration 0006 on a database holding a transaction gives it `kind = 'entry'` and `destinationAccountId = null` on its revision and settlement (door 1)
Proof: run node | ✓ transfer migration > TR29 migration 0006 makes every existing transaction an entry with no destination

### Appended after verification

**C30** - Patching a transfer with `type: "receipt"` answers `400` with `type must not be sent for a transfer`; patching "Salary" with a `destinationAccountId` answers `400` with `destinationAccountId is only for a transfer`; both are listed unchanged (AC 3, on edit; Verifier F1)
Proof: run node | ✓ Transfers > TR30 editing refuses a type on a transfer and a destination on an entry

**C31** - A transfer whose `destinationAccountId` is another user's account or an unknown id answers `400` with `destinationAccountId must be an existing one of yours` on create, stores nothing; the same on edit leaves the transfer unchanged (Swept authorization; Verifier F2)
Proof: run node | ✓ Transfers > TR31 a destination account that is unknown or of another user is refused

## Coverage

| Set (size) | Member -> proof | Unproven |
| --- | --- | --- |
| PRD journey states (16) | create one-off C1, C6 · same account C2, C7, C23 · recurring C4 · instalment C5 · month list C8, C10 · summary without filters C12 · account filter C13 · both accounts C14 · category filter C11, C15 · settle C16, C24 · settle different amount C16 · undo C18 · edit C19, C23 · stop C20 · delete C21, C22 · account deleted C25, C26 · category deleted C27 | - |
| `POST /transactions` statuses this feature adds to (2) | 201 C1 · 400 C2, C3, C31 | - |
| `GET /transactions?month=` statuses this feature adds to (1) | 200 C8, C9 | - |
| `PATCH /transactions/:id/occurrences/:date` statuses this feature adds to (2) | 200 C19 · 400 C2, C30, C31 | - |
| settlement and delete routes statuses this feature adds to (2) | 200 C16, C18 · 204 C21 | - |
| one-way doors (2) | stored shape C1, C17, C19, C28, C29 · contract fields C1, C8, C9 | - |
| totals rule (4 filter cases) | none C12 · one account C13 · both accounts C14 · category C15 | - |
| change on both sides (6 actions) | settle C16 · settle in a series C17 · undo C18 · edit C19 · end C20 · delete C21 | - |
| copies of values (4 places) | settlement snapshot C16 · split by settle C17 · split by edit C19 · shifted series C19 | - |
| page controls added or changed (6) | Quick Add "Transfer" C6 · "Destination account" C6, C7 · edit "Destination account" C23 · Delete confirmation C22 · End series confirmation C22 · "Settle" on a side C24 | - |

## Swept

- validation: C2, C3, C7, C23, C30
- failure modes: existing - each split and shift runs in one database transaction (repository); a refused request stores nothing (C2, C3)
- idempotency: existing - settling an already settled occurrence answers 409 (`TransactionService.settle`)
- authorization: existing - the 401, 404 and 409 answers of these routes are unchanged and keep their existing tests (transactions component and router tests); every route resolves the acting user (401 without one), another user's id answers 404, and an account of another user is refused like an unknown one (`requireOwnReferences`, now also for `destinationAccountId`, C31)
- concurrency: n/a - a single owner; each write is one database transaction
- data lifecycle: C25, C27, C28, C29 - deletes keep both sides, a backup keeps a transfer, the migration keeps existing data as entries
- dependency failure: n/a - no external call
- state transitions: C16, C17, C18, C20, C21
- observability: n/a - no logging requirement in this feature

## Handoff

- **Settled mid-build:** none
- **Dispatched:** Verifier at `1730c27` - returned, 2 findings, closed at `35c0242` (no screens sub-agent: no criterion cites a capture)
- **Boundary:** C1-C29 green at `e5c27fa` (`proofs.md`: 39 pass, 0 fail)
- **Abandoned:** none
- **Walked:** 2026-12-02, the built app (`pnpm build`, API serving `apps/web/dist`) on a fresh database in a 1280 x 900 Chromium window, signed in as a seeded test user, with accounts Bank and Cash and category Savings. Quick add: Type "Transfer" showed "Destination account"; adding "Cash for trip" 200 Bank → Cash listed two rows, "Bank · Transfer to Cash · Savings" -200.00 and "Cash · Transfer from Bank · Savings" +200.00, day balance 0.00 and every summary total 0.00. "Mark as settled" on the Bank row showed both rows settled. "Show details" on the Cash row showed Type Transfer, From Bank, To Cash; "Delete" opened "This transaction is a transfer between accounts. Both sides will be deleted. Do you want to continue?" and confirming left "No transactions this month". At 375 x 800 `document.documentElement.scrollWidth` read 375. The owner reaches a transfer from Quick add (Type), and Delete or End series from the ▾ details of either side.
