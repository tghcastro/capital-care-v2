# Transaction Details, Edit and Delete checks

Build: `pnpm type-check`; `pnpm lint`; `pnpm build`
Run node: `npx vitest run --project node --reporter=verbose`
Run web: `npx vitest run --project web --reporter=verbose`
Plan: `.specs/features/transaction-details-edit-and-delete/plan.md`

38 checks in 6 slices · 3 one-way doors · 0 open

The rule tests (`modules/ledger/src/transaction/__test__/transaction.split.test.ts`, C8 and unit cases for the split, totals and notes) run the service over the in-memory repository. The API tests (`apps/api/test/transaction-details-edit-and-delete.component.test.ts`) drive the real API on a disposable database through the plan's examples. The migration test (`modules/ledger/src/transaction/__test__/transaction.migration.test.ts`) runs migrations 0000 to 0003 on a database, writes the "before" rows, then runs 0004. The page tests (`apps/web/src/routes/__test__/TransactionDetails.test.tsx`) perform each gesture with Testing Library against MSW and read what the page sent. Test titles carry `TD<n>`, the number of the check they prove.

## Checks

### S1 - Settling an occurrence of a series splits it out as a one-off

**C1** - Settling "Sofa" (300.00 from 2027-01-10, 1 of 12) on 2027-10-10 returns `status: "settled"`, `series: false`, `totals: null`, a `transactionId` other than the series, amount `300`; settling with amount `310` returns `310` (AC 1)
Proof: run node | ✓ Transaction details > TD1 settling an occurrence of a series returns a settled one-off with its own id
Proof: run node | ✓ Transaction details > TD1 settling with an amount keeps the amount given

**C2** - After settling "Sofa" on 2027-10-10, 2027-07-10 to 2027-09-10 share one `transactionId`, 2027-11-10 and 2027-12-10 share another, and 2027-11-10 is instalment 11 of 12; monthly "Rent" from 2027-01-31 settled on 2027-02-28 lists March 2027 on 2027-03-31 (AC 2)
Proof: run node | ✓ Transaction details > TD2 settling in the middle leaves an earlier and a later series with the same dates and numbers
Proof: run node | ✓ Transaction details > TD2 the later piece keeps the month-end anchor

**C3** - Settling the first occurrence of monthly "Condo fees" (from 2026-11-05) leaves the series starting at 2026-12-05 and nothing earlier; settling "Sofa" on 2027-12-10 leaves nothing after it (AC 3)
Proof: run node | ✓ Transaction details > TD3 settling the first occurrence leaves no earlier piece
Proof: run node | ✓ Transaction details > TD3 settling the last instalment leaves no later piece

**C4** - Weekly "Cleaning service" from 2026-11-05, settled on 2026-11-12, is listed on 2026-11-19 and on 2027-11-04 (AC 4)
Proof: run node | ✓ Transaction details > TD4 the later piece of a series with no end has no end

**C5** - "Sofa" settled on 2027-10-10 returns `instalment: { number: 10, total: 12 }` and `series: false` (AC 5)
Proof: run node | ✓ Transaction details > TD5 the one-off keeps the instalment label

**C6** - Undoing the settlement of "Sofa" 2027-10-10 returns it `forecast`, `series: false`, with the one-off's `transactionId`; 2027-09-10 and 2027-11-10 keep different `transactionId`s (AC 6)
Proof: run node | ✓ Transaction details > TD6 undoing the settlement leaves a forecast one-off and the pieces apart

**C7** - `GET /transactions/balance` for 2027-10 and 2027-12 returns the same days and totals before and after settling "Sofa" on 2027-10-10 at its forecast amount (AC 7)
Proof: run node | ✓ Transaction details > TD7 settling at the forecast amount keeps every balance

**C8** - "Condo fees" 450.00 from 2026-11-05, changed from 2027-03-05 to 500.00, settled on 2027-01-05: 2027-02-05 lists `450`, 2027-03-05 lists `500` (AC 8)
Proof: run node | ✓ Transaction details > TD8 the later piece keeps a change planned after the settled occurrence

### S2 - Changing a transaction

**C9** - Changing only `notes` on "Condo fees" 2027-01-05 returns the new notes on 2026-11-05 and 2027-04-05 with the same `transactionId` (AC 9)
Proof: run node | ✓ Transaction details > TD9 changing only the notes reaches every occurrence without a split

**C10** - "Solar panels" 20.00 from 2026-11-15, 10 of 100, 2027-06-15 changed to `25`: 2027-05-15 lists `20`; 2027-06-15 lists `25`, instalment 17 of 100, a new `transactionId`; 2034-05-15 lists `25`, 100 of 100 (AC 10)
Proof: run node | ✓ Transaction details > TD10 changing a later forecast occurrence splits the series from it

**C11** - Changing "Condo fees" 2026-11-05 to `430` lists 2027-05-05 at `430` with the same `transactionId` (AC 11)
Proof: run node | ✓ Transaction details > TD11 changing the first occurrence changes the whole series

**C12** - "Sofa" split at settled 2027-10-10, 2027-08-10 changed to `320`: 2027-09-10 lists `320`, 2027-11-10 lists `300` (AC 12)
Proof: run node | ✓ Transaction details > TD12 a change in the earlier piece does not reach the later piece

**C13** - "Solar panels" with notes "Installer: SunCo", 2027-06-15 changed to `25` with notes "New rate": 2027-06-15 returns "New rate", 2027-05-15 returns "Installer: SunCo" (AC 13)
Proof: run node | ✓ Transaction details > TD13 notes changed with another field go to the new piece only

**C14** - Settled one-off "New office chair" at 229.00, category changed to "Health": `settled`, category "Health" (AC 14)
Proof: run node | ✓ Transaction details > TD14 a settled one-off stays settled after a change

**C15** - "Solar panels" with notes "Installer: SunCo", 2027-06-15 moved to 2027-06-20: 2027-06-20 is 17 of 100 with notes "Installer: SunCo" and totals `340` / `2000` / `1660`; 2026-12-15 totals `220` / `320` / `100` (AC 15)
Proof: run node | ✓ Transaction details > TD15 moving a forecast occurrence keeps notes, numbers and totals

### S3 - Totals of an instalment series

**C16** - "Solar panels" 20.00 from 2026-11-15, 10 of 100: 2026-11-15 `200` / `2000` / `1800`; 2027-06-15 `340` / `2000` / `1660`; 2034-05-15 `2000` / `2000` / `0`; with 2026-11-15 to 2027-05-15 settled, 2027-06-15 is still `340` / `2000` / `1660` (AC 16)
Proof: run node | ✓ Transaction details > TD16 totals follow the occurrence shown
Proof: run node | ✓ Transaction details > TD16 settlements do not change the totals

**C17** - "Solar panels" 2027-06-15 changed to `25`: 2026-12-15 `220` / `320` / `100`; 2027-05-15 `320` / `320` / `0`; 2027-06-15 `425` / `2500` / `2075` (AC 17)
Proof: run node | ✓ Transaction details > TD17 after a change each piece has its own totals

**C18** - "Sofa" with 2027-01-10 to 2027-06-10 and 2027-10-10 settled: 2027-07-10 `2100` / `2700` / `600`; 2027-11-10 `3300` / `3600` / `300` (AC 18)
Proof: run node | ✓ Transaction details > TD18 after settlements each piece has its own last instalment

**C19** - "Sofa" with 1 to 6 settled, ended from 2027-09-10: 2027-07-10 `2100` / `2400` / `300`, instalment 7 of 12 (AC 19)
Proof: run node | ✓ Transaction details > TD19 an ended series counts up to its last remaining instalment

**C20** - `totals` is null for one-off "Dentist", for "Sofa" settled on 2027-10-10 and for monthly "Condo fees" (AC 20)
Proof: run node | ✓ Transaction details > TD20 one-offs, former occurrences and open series have no totals

### S4 - Notes

**C21** - Created with notes "Bought at the outlet store.\nWarranty until 2028-11-10." every occurrence returns them identical; created without notes returns `notes: null` (AC 21)
Proof: run node | ✓ Transaction details > TD21 notes come back exactly as entered
Proof: run node | ✓ Transaction details > TD21 no notes returns null

**C22** - `notes` of 2000 characters is accepted, of 2001 answers 400 "notes must not exceed 2000 characters", of 2000 emoji is accepted, on `POST` and on `PATCH` (AC 22)
Proof: run node | ✓ Transaction details > TD22 accepts notes of 2000 characters
Proof: run node | ✓ Transaction details > TD22 rejects notes of 2001 characters
Proof: run node | ✓ Transaction details > TD22 accepts notes of 2000 emoji

**C23** - `notes: 5` answers 400 "notes must be a string" on `POST` and on `PATCH` (AC 23)
Proof: run node | ✓ Transaction details > TD23 rejects notes that are not a string

**C24** - `PATCH` with `notes: ""` and with `notes: "   "` on "Condo fees" returns `notes: null` on every occurrence (AC 24)
Proof: run node | ✓ Transaction details > TD24 empty or blank notes are stored as no notes

**C25** - "Gym" with notes "Plan: basic", 2026-11-05 settled, notes on 2026-12-05 changed to "Plan: premium": 2026-11-05 "Plan: basic", 2026-12-05 and 2027-01-05 "Plan: premium" (AC 25)
Proof: run node | ✓ Transaction details > TD25 each piece keeps its own copy of the notes

### S5 - Deleting a one-off and ending a series

**C26** - Deleting settled one-off "New office chair" (2026-11-10) answers 204 and November 2026 lists nothing on 2026-11-10; so does a forecast one-off (AC 26)
Proof: run node | ✓ Transaction details > TD26 deleting a one-off removes it

**C27** - "Sofa" with 2027-10-10 settled, ended from 2027-09-10: September 2027 lists nothing, October lists "Sofa" settled, November and December list instalments 11 and 12, July lists 7 of 12 (AC 27)
Proof: run node | ✓ Transaction details > TD27 ending a series removes its own piece from the date and keeps the rest

**C28** - Migration 0004 on a database with monthly "Gym" settled on 2026-11-05 and one-off "New office chair" settled: "Gym" 2026-11-05 is `forecast`, the chair stays `settled` (AC 28)
Proof: run node | ✓ Migration 0004 > TD28 deletes the settlements of series and keeps those of one-offs

### S6 - Details, edit, delete and end in the web page

**C29** - "Show details" on "Car loan" 17 of 48 shows Date, Description, Amount, Type, Account, Category, Status, "Instalment 17 of 48", Notes and, with totals, "Up to this instalment", "Total", "Left"; monthly "Condo fees" shows "Repeats Monthly" and no totals; "Hide details" hides them (AC 29)
Proof: run web | ✓ Transaction details page > TD29 Show details shows every field and the totals of an instalment
Proof: run web | ✓ Transaction details page > TD29 a monthly entry shows Repeats Monthly and no totals, and Hide details hides them

**C30** - "Edit" opens a form with description, amount, type, category, account, date and notes holding the occurrence's values (AC 30)
Proof: run web | ✓ Transaction details page > TD30 Edit opens the form with the current values

**C31** - The open form says "This change applies to this occurrence only." for a one-off, and "This change applies to this occurrence and every later one." plus "Notes apply to every occurrence of this series." for a forecast occurrence of a series (AC 31)
Proof: run web | ✓ Transaction details page > TD31 the form says what a change reaches

**C32** - Saving after changing only the amount sends `PATCH .../occurrences/<date>` with `{ "amount": "25" }`, closes the form and refetches the month and the balance; a 400 with detail "amount must be greater than zero" is shown and the form stays open with what was typed (AC 32)
Proof: run web | ✓ Transaction details page > TD32 Save sends only the changed fields and refreshes
Proof: run web | ✓ Transaction details page > TD32 a refused save shows the API detail and keeps the form

**C33** - "Delete" on a one-off asks "Delete this transaction? This cannot be undone."; "Delete" sends `DELETE .../occurrences/<date>` and refreshes, "Cancel" sends nothing (AC 33)
Proof: run web | ✓ Transaction details page > TD33 Delete asks first and removes the one-off
Proof: run web | ✓ Transaction details page > TD33 Cancel keeps the one-off

**C34** - "End series from here" asks "End this series from 2027-01-05? This occurrence and every later one will be removed."; "End series" sends `DELETE .../occurrences/2027-01-05` and refreshes, "Cancel" sends nothing (AC 34)
Proof: run web | ✓ Transaction details page > TD34 End series from here asks first and ends the series
Proof: run web | ✓ Transaction details page > TD34 Cancel keeps the series

**C35** - Quick Add with two lines in "Notes" sends them as `notes` (AC 35)
Proof: run web | ✓ Transaction details page > TD35 Quick Add sends the notes

**C36** - The "Recurring" marker shows on an occurrence with `series: true` and not on a settled former instalment with `series: false` (AC 36)
Proof: run web | ✓ Transaction details page > TD36 the Recurring marker follows series

**C37** - Notes "Line one\nLine two" show in the details on two lines (AC 37)
Proof: run web | ✓ Transaction details page > TD37 notes keep their line breaks

**C38** - At 375 px wide the details, the form and the confirmations fit without horizontal page scroll (AC 38)
Proof: walk - open the page at 375 px, expand a row, open Edit, open Delete and End series, and read `document.documentElement.scrollWidth <= 375`

## Coverage

| Set (size) | Member -> proof | Unproven |
| --- | --- | --- |
| PRD journey states (18) | open details C29 · start editing C30 · before saving C31 · change forecast one-off C32 · change settled one-off C14 · change forecast occurrence of a series C10 · settle occurrence of a series C1, C2 · change settled occurrence C14 · undo settlement C6 · delete one-off C26, C33 · end series C27, C34 · totals C16 · totals after a split C17, C18 · no totals C20 · add notes C21, C35 · notes in a series C9 · notes after a split C25 · move date C15 | - |
| `POST /transactions` statuses this feature adds to (2) | 201 C21 · 400 C22, C23 | - |
| `GET /transactions?month=YYYY-MM` statuses this feature adds to (1) | 200 C16, C20 | - |
| `PATCH /transactions/:id/occurrences/:date` statuses this feature adds to (2) | 200 C9, C10 · 400 C22, C23 | - |
| `PUT /transactions/:id/occurrences/:date/settlement` statuses this feature adds to (1) | 200 C1, C5 | - |
| one-way doors (3) | stored columns C9, C2, C5, C21 · migration 0004 C28 · contract fields C16, C20, C21, C36 | - |
| totals rule (7) | 10 of 100 C16 · 17 of 100 C16 · 100 of 100 C16 · with settlements C16 · after a change C17 · after settlements C18 · ended C19 | - |
| split by settle (5 positions) | middle C2 · first C3 · last C3 · open end C4 · month-end anchor C2 | - |
| notes rule (6 examples) | exact C21 · none C21 · 2000/2001/emoji C22 · not a string C23 · blank C24 · split copy C25 | - |
| page controls added (8) | "Show details" C29 · "Hide details" C29 · "Edit" C30 · "Save" C32 · "Delete" C33 · "End series from here" C34 · "Cancel" C33, C34 · Quick Add "Notes" C35 | - |

## Swept

- validation: C22, C23, C24
- failure modes: C32 - a refused save keeps the form; each split runs in one database transaction (repository)
- idempotency: existing - settling an already settled occurrence answers 409 (`TransactionService.settle`)
- authorization: existing - every route resolves the acting user (401 without one) and another user's id answers 404 (transactions component and router tests); the 400 of a bad month and the 409 of a double settle are unchanged and keep their existing tests
- concurrency: n/a - a single owner; each split is one database transaction
- data lifecycle: C21, C24, C25, C28 - notes come back unchanged, blank notes are stored as none, the migration keeps one-off settlements
- dependency failure: n/a - no external call
- state transitions: C1, C6, C10, C11, C14, C26, C27
- observability: n/a - no logging requirement in this feature

## Handoff

- **Settled mid-build:** 2026-12-01 - ending a series stays within its own piece: "C. We don't need link between both splits in you example" (AD-019)
- **Dispatched:** Verifier at `da0c58d` - returned, 5 findings, closed at `cb16892` (no screens sub-agent: no criterion cites a capture)
- **Boundary:** C1-C38 green at `cb16892` (`proofs.md`: 52 pass, 0 fail)
- **Abandoned:** none
- **Walked:** 2026-12-01, the built app (`pnpm build`, API serving `apps/web/dist`) on a fresh database in a 375 x 800 Chromium window, with "Sofa" (300.00, 1 of 12, two-line notes) and one-off "Dentist" this month. "Show details" (▾ beside each row) opened Date to Notes, "Instalment 1 of 12" and the totals 300.00 / 3,600.00 / 3,300.00, notes on two lines; "Edit" opened the form; "End series from here" and "Delete" opened their confirmations; `document.documentElement.scrollWidth` read 375 in all four states (C38). The owner reaches the details with the ▾ button on any row, Edit and Delete or End series from there.
