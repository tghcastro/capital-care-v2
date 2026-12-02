# Transfers Between Accounts

**Approved**: 2026-12-02 - user: "approve"

## Problem

Moving money between the owner's own accounts (from Bank to Cash, or 100.00 a month for 10 months
between two accounts) has no single operation. The owner records a Debit in one account and a
Receipt in the other. Every move inflates Total received and Total debits, although no money came
in or went out, and nothing keeps the two entries consistent: editing, settling or deleting one
leaves the other unchanged. The PRD gives no usage data; this is the owner's own judgment from using
the tool.

When this ships, the owner records a move between accounts once, as a transfer. Both accounts'
balances move by the same amount, the unfiltered totals show only real receipts and debits, and
every change (edit, settle, undo, end, delete) applies to both sides at once.

## Shape

Reuses the existing transaction schedule (one-off, recurrence, instalments), its revisions,
settlements, the CAP-9 split rules (settling or changing an occurrence of a series splits it,
AD-017, AD-018, AD-019), the month list, the balance computation and its carry-over, and the CAP-9
details panel (Edit, Delete, End series). A transfer is one transaction that carries a destination
account; the list expands each of its occurrences into two sides. Because the destination account
travels with the occurrence values, every split, settlement snapshot and planned change carries it
the same way it carries the source account. The rules that change an outcome (same-account refusal,
how a side is expanded, which side counts in which total under which filter, what a delete
removes) run in the API (`modules/ledger`, AD-006) and are proven there by component tests; the web
sends the transfer's fields and shows what comes back.

1. owner fills the quick-add form with "Transfer", a source and a destination account -> `QuickAdd` (exists) - validates with `createTransactionSchema` (exists, gains `kind` and `destinationAccountId`) and sends - `createApiClient.createTransaction` (exists) - `POST /transactions`
2. `TransactionService.createTransaction` (exists) - refuses the same account on both sides; persists one `Transaction` with `kind = 'transfer'` and a revision holding `accountId` (source), `destinationAccountId` and a stored type of debit (door 1)
3. `TransactionService.listMonth` (exists) - expands each transfer occurrence into a source side (`debit`, source account) and a destination side (`receipt`, destination account), each with `transfer: { side, otherAccountId }`; filters are applied per side
4. `TransactionService.balance` (exists) and its opening balance - without an account filter, leave transfer sides out of `received` and `debits` (they still enter the running balance, where they cancel); with an account filter, count each matching side as its type
5. `editOccurrence`, `settle`, `unsettle`, `stopFrom` (exist) - act on the one transaction, so both sides change together; `TransactionValues` gains `destinationAccountId` and `NewTransaction` gains `kind`, so `splitSeries`, `shiftSeries` and settlement snapshots copy both (door 1)
6. out: the page refetches the month list and balance; `TransactionsPage` (exists) shows "Transfer to <account>" / "Transfer from <account>" on each side; `TransactionDetails` (exists) shows the two accounts, edits a transfer with a destination account instead of a type, and asks the transfer confirmation before Delete or End series

```mermaid
sequenceDiagram
    participant Q as QuickAdd
    participant C as createApiClient
    participant T as TransactionService
    participant P as TransactionsPage
    participant D as TransactionDetails
    Q->>C: 1. createTransaction({ kind: transfer, accountId, destinationAccountId })
    C->>T: 2. POST /transactions - one transaction, kind transfer
    P->>T: 3. GET /transactions?month= - two sides per occurrence
    P->>T: 4. GET /transactions/balance?month= - totals per filter rule
    D->>T: 5. PATCH / settle / unsettle / DELETE - one transaction, both sides
    T-->>P: 6. refetch, "Transfer to X" / "Transfer from Y"
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | an `Occurrence` was one entry of one transaction; a transfer's occurrence is now listed as two sides sharing `transactionId` and `date`, told apart by `transfer.side` - the web row key and the open/entering state (`<transactionId>-<date>` today) gain the side; settle and details act on `transactionId` + `date`, so both rows follow |
| domain | `TransactionValues` gains `destinationAccountId` (null for a normal entry); every place that copies values (revisions, settlement snapshots, split pieces, shifted series, planned changes) copies it |
| stored data | nothing to migrate - every existing transaction gets `kind = 'entry'` and `destinationAccountId = null` by column default |
| readers | `GET /transactions` (S2), `GET /transactions/balance` and its opening balance (S3), the backup/restore commands (copy whole tables; S5 proves a round trip keeps a transfer), the account and category deletes (S5), `deleteLedgerDataOfUser` (deletes by transaction, unchanged) |

```mermaid
erDiagram
    Transaction ||--|{ TransactionRevision : "values from a date"
    Transaction ||--o{ TransactionSettlement : "settled on a date"
    Account |o--o{ TransactionRevision : "source (accountId)"
    Account |o--o{ TransactionRevision : "destination (destinationAccountId)"
    Account |o--o{ TransactionSettlement : "source and destination"
    Category |o--o{ TransactionRevision : "category"
```

New: `transaction.kind`, and `destinationAccountId` on `transaction_revision` and
`transaction_settlement`, referencing `account` with `ON DELETE SET NULL` (door 1).

```mermaid
stateDiagram-v2
    [*] --> Forecast : create transfer (both sides)
    Forecast --> Settled : settle (both sides, forecast or entered amount)
    Settled --> Forecast : undo settlement (both sides)
    Forecast --> [*] : delete / end series (both sides)
    Settled --> [*] : delete (both sides)
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `POST /transactions` | adds optional `kind` (`entry` default, `transfer`) and `destinationAccountId` (required for a transfer); a transfer takes no `type` | the transaction, with `kind` and `destinationAccountId` | `201`, `400` (same account, missing destination, `type` on a transfer, `destinationAccountId` on an entry), `400` (unknown account or category, as today), `401` | the signed-in owner; no token gets `401` |
| `GET /transactions?month=` | unchanged | each occurrence gains `kind`, `destinationAccountId` and `transfer`: `null`, or `{ side, otherAccountId }` with `side` = `source` or `destination` | `200`, `400`, `401` | the signed-in owner |
| `PATCH /transactions/:id/occurrences/:date` | adds optional `destinationAccountId` for a transfer; `type` on a transfer, or `destinationAccountId` on an entry, is refused | the occurrence (source side for a transfer) | `200`, `400` (same account, `type` on a transfer, `destinationAccountId` on an entry), `404`, `401` | the signed-in owner |
| `PUT`/`DELETE .../settlement`, `DELETE /transactions/:id/occurrences/:date` | unchanged | the occurrence (source side for a transfer) / `204` | `200`, `204`, `404`, `409`, `401` | the signed-in owner |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Stored transfer shape | migration `0006`: `ALTER TABLE transaction ADD kind text NOT NULL DEFAULT 'entry'` (`entry` or `transfer`); `ALTER TABLE transaction_revision ADD destinationAccountId text REFERENCES account(id) ON DELETE SET NULL`; the same column on `transaction_settlement`. A transfer is one `transaction` row; `accountId` is the source, `type` is stored as `debit`. Pieces split from a transfer series keep `kind = 'transfer'` | two linked transactions (`transferId` on each): every edit, settle, split, end and delete has to touch two schedules in step, and the PRD's main risk ("one side out of step") stays possible in data; a separate `transfer` table: duplicates the schedule, revision, settlement and split machinery |
| 2. Consumed contract | `kind`, `destinationAccountId` on create/patch; `kind`, `destinationAccountId` and `transfer: { side, otherAccountId }` or `null` on every listed occurrence | listing a transfer as one row with two accounts: the month list, running balance and account filter all work per account and per entry, and the PRD lists both sides separately |

- Nothing else in this change is hard to reverse

## Criteria

### S1: Create a transfer (P1)

The owner records a move between two accounts once, one-off, recurring or in instalments.

**Acceptance Criteria**

1. WHEN the owner posts a transfer with date, description, category, amount, source and destination accounts THEN the API SHALL answer `201` with `kind: "transfer"`, `accountId` = source, `destinationAccountId` = destination, and no other transaction SHALL be created
2. IF the source and destination accounts are the same, on create or on edit THEN the API SHALL answer `400` with `source and destination accounts must be different` and store nothing
   - Bank → Bank on create → `400`; a transfer Bank → Cash edited to destination Bank → `400`, unchanged; Bank → Cash → `201`
3. IF a transfer has no `destinationAccountId`, or carries a `type` THEN the API SHALL answer `400`; IF a normal entry carries a `destinationAccountId` THEN the API SHALL answer `400`
4. WHEN a transfer is created with `recurrence: "monthly"` THEN every month from its date on SHALL list both sides, with no end
5. WHEN a transfer is created with `instalment: { number: 1, total: 10 }` and amount 100.00 THEN each of the 10 months SHALL list both sides with amount `100` and the same `instalment` number and total, and the 11th month SHALL list neither
6. WHEN the owner chooses "Transfer" in the quick-add form THEN the page SHALL ask for a destination account instead of the Receipt/Debit choice, and on submit SHALL send `kind: "transfer"` with both accounts
7. IF the owner picks the same account as source and destination in the form THEN the page SHALL send nothing and show `source and destination accounts must be different`

### S2: Both sides in the month list (P1)

Each side is listed in its account and shown as a transfer naming the other account.

**Acceptance Criteria**

8. WHEN the month of a transfer Bank → Cash of 200.00 is listed THEN the API SHALL return two occurrences with the same `transactionId`, date, description, category, amount and status: one `debit` in Bank with `transfer: { side: "source", otherAccountId: <Cash> }` and one `receipt` in Cash with `transfer: { side: "destination", otherAccountId: <Bank> }`
9. WHEN a normal transaction is listed THEN its occurrence SHALL carry `kind: "entry"` and `transfer: null`
10. WHEN the page shows a transfer side THEN it SHALL show "Transfer to Cash" on the Bank side and "Transfer from Bank" on the Cash side, as two separate rows
11. WHILE an account filter selects only Bank the list SHALL show only the Bank side; WHILE a category filter selects the transfer's category the list SHALL show both sides

### S3: Totals and balances (P1)

Transfers move balances between accounts and never inflate unfiltered totals. Background for the
examples: categories Income, Savings, Leisure; accounts Bank, Cash; 2027-03-01 Salary, Income,
Bank, receipt 3,000.00; 2027-03-20 Restaurant, Leisure, Cash, debit 500.00; transfer 2027-03-10
"Cash for trip", Savings, Bank → Cash, 200.00.

**Acceptance Criteria**

12. WHILE no filter is active `GET /transactions/balance` SHALL leave transfer sides out of `received` and `debits`, and the running balance, `net` and `finalBalance` SHALL be what they are without the transfer
    - March 2027 → received `3000`, debits `500`, net `2500`, final `2500`
13. WHILE an account filter selects one account the balance SHALL count that account's side as its type in the totals, the running balance and the opening balance carried into later months
    - Bank → received `3000`, debits `200`, final `2800`; Cash → received `200`, debits `500`, final `-300`; April 2027 with Cash → final `-300`
14. WHILE an account filter selects both accounts of a transfer the balance SHALL count each side as its type
    - Bank and Cash → received `3200`, debits `700`, net `2500`, final `2500`
15. WHILE a category filter is active the transfer's sides SHALL follow the existing category rules (running balance from 0.00, totals hidden, AD-005)

### S4: Every change applies to both sides (P1)

Edit, settle, settle at a different amount, undo, end and delete act on the transfer as a whole.

**Acceptance Criteria**

16. WHEN the transfer's occurrence is settled THEN both sides SHALL be listed `settled`; WHEN it is settled with amount 180.00 THEN both sides SHALL show `180` and the Bank-filtered March final balance SHALL be `2820`
17. WHEN an occurrence of a recurring or instalment transfer is settled THEN the settled one-off split out of it (AD-017) SHALL still list both sides as a transfer, and so SHALL the later piece of the series
18. WHEN a settlement is undone THEN both sides SHALL be listed `forecast` with the forecast amount
19. WHEN a transfer occurrence is edited (date, description, category, amount, source or destination) THEN both sides SHALL show the change; for a series the CAP-9 rules apply (AD-018): a forecast occurrence changes it and the later occurrences of its piece, and a split piece stays a transfer on both sides
20. WHEN a recurring transfer is ended from a date THEN neither side SHALL be listed from that date on, and earlier occurrences SHALL stay
21. WHEN a one-off transfer is deleted THEN neither side SHALL be listed, and the Cash-filtered March final balance SHALL be `-500`
22. WHEN the owner uses Delete on a transfer side in the details THEN the page SHALL ask "This transaction is a transfer between accounts. Both sides will be deleted. Do you want to continue?"; WHEN they use End series on a transfer side THEN the page SHALL ask "This transaction is a transfer between accounts. Both sides will be ended from this date. Do you want to continue?"; on confirm it SHALL send the delete and refetch, on cancel it SHALL send nothing
23. WHEN the owner opens the details of a transfer side THEN the page SHALL show Type "Transfer", "From" with the source account and "To" with the destination account; WHEN they use Edit THEN the form SHALL offer source and destination accounts instead of the type, and IF both are the same THEN it SHALL send nothing and show `source and destination accounts must be different`
24. WHILE the owner settles or undoes one side on the page the request SHALL act on the transfer, and both rows SHALL show the new status after the refetch

### S5: Deleted accounts and categories (P2)

**Acceptance Criteria**

25. WHEN an account used as a transfer's destination is deleted THEN the destination side SHALL stay listed with `accountId: null` and `transfer.side: "destination"`, the source side SHALL keep its account with `otherAccountId: null`, and the source account's balance SHALL not change; the same holds mirrored for a deleted source
26. WHEN the page shows a transfer side whose other account was deleted THEN it SHALL show "Transfer to No account" / "Transfer from No account"
27. WHEN a category used by a transfer is deleted THEN both sides SHALL stay with `categoryId: null`
28. WHEN a database holding a transfer is backed up and restored THEN the restored month SHALL list both sides as before

## Out of scope

| Excluded | Why |
| --- | --- |
| Converting a Debit + Receipt pair into a transfer, or back | PRD Boundary Out: the owner starts fresh at cutover |
| Changing one side alone | PRD Boundary Out: both sides always change together |
| Different amounts per side, currencies | PRD Boundary Out: accounts have no currency |
| Reports and charts | PRD Boundary Out |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| The refusal message | `source and destination accounts must be different` | PRD: "A message that the two accounts must be different"; same message on web and API through the shared schema | n |
| How the form offers a transfer | a third choice "Transfer" beside Receipt and Debit, which swaps the type for a destination account | layout is the builder's call; the PRD names the fields | n |
| The End series confirmation text for a transfer | "This transaction is a transfer between accounts. Both sides will be ended from this date. Do you want to continue?" | the PRD gives the Delete text only; CAP-9 already confirms End series, so the transfer wording follows the PRD's Delete text | n |
| Unfiltered totals when one account of a transfer was deleted | both sides still stay out of the totals (they still cancel) | PRD: "Transfers count in no total" without filters; the "No account" filter selects the side with no account like any entry | n |

**Open questions:** none - all resolved or logged above. The earlier question about a web delete control is settled by CAP-9 (#78), which added Edit, Delete and End series to every transaction.

## Sources

- `.prd/transfers-between-accounts.md` - confirmed by tghcastro, 2026-11-30 - scope, journey states, acceptance scenarios (the March 2027 examples)
- `.specs/features/transaction-details-edit-and-delete/plan.md` and AD-017 to AD-019 - the split, edit, end and details behaviour this reuses (merged 2026-12-01, #78)
- Linear CAP-11 - acceptance criteria and Agent notes (balance rules belong in the API, AD-005, AD-006); its open questions are answered by the PRD Boundary and Journey
