# Transaction Details, Edit and Delete verification

**Verdict**: PASS - the 5 findings below are closed at cb16892 (builder; no second Verifier, per verify.md)
**Proofs**: `proofs.md` at cb16892 (52 pass, 0 fail); the Verifier judged da0c58d
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `transaction-details-edit-and-delete.component.test.ts` `TD1 settling an occurrence of a series returns a settled one-off with its own id`, `TD1 settling with an amount keeps the amount given` | yes |
| C2 | `transaction-details-edit-and-delete.component.test.ts` `TD2 settling in the middle leaves an earlier and a later series with the same dates and numbers`, `TD2 the later piece keeps the month-end anchor` | yes |
| C3 | `transaction-details-edit-and-delete.component.test.ts` `TD3 settling the first occurrence leaves no earlier piece`, `TD3 settling the last instalment leaves no later piece` | yes |
| C4 | `transaction-details-edit-and-delete.component.test.ts` `TD4 the later piece of a series with no end has no end` | yes |
| C5 | `transaction-details-edit-and-delete.component.test.ts` `TD5 the one-off keeps the instalment label` | yes |
| C6 | `transaction-details-edit-and-delete.component.test.ts` `TD6 undoing the settlement leaves a forecast one-off and the pieces apart` | yes |
| C7 | `transaction-details-edit-and-delete.component.test.ts` `TD7 settling at the forecast amount keeps every balance` | yes |
| C8 | now `transaction.split.test.ts` (was `transaction-details-edit-and-delete.component.test.ts`) `TD8 the later piece keeps a change planned after the settled occurrence` | no - the "planned change" is made with `PATCH` on 2027-03-05, which now splits the series there (C10), so at settle time 2027-03-05 is already another piece; the `laterRevisions` copy in `settle` is never exercised and the test passes without it |
| C9 | `transaction-details-edit-and-delete.component.test.ts` `TD9 changing only the notes reaches every occurrence without a split` | yes |
| C10 | `transaction-details-edit-and-delete.component.test.ts` `TD10 changing a later forecast occurrence splits the series from it` | yes - values, numbering and new id asserted; the clause "replacing changes planned for later dates" has no case |
| C11 | `transaction-details-edit-and-delete.component.test.ts` `TD11 changing the first occurrence changes the whole series` | yes |
| C12 | `transaction-details-edit-and-delete.component.test.ts` `TD12 a change in the earlier piece does not reach the later piece` | yes |
| C13 | `transaction-details-edit-and-delete.component.test.ts` `TD13 notes changed with another field go to the new piece only` | yes |
| C14 | `transaction-details-edit-and-delete.component.test.ts` `TD14 a settled one-off stays settled after a change` | yes |
| C15 | `transaction-details-edit-and-delete.component.test.ts` `TD15 moving a forecast occurrence keeps notes, numbers and totals` | yes |
| C16 | `transaction-details-edit-and-delete.component.test.ts` `TD16 totals follow the occurrence shown`, `TD16 settlements do not change the totals` | yes - at Component level only (see findings) |
| C17 | `transaction-details-edit-and-delete.component.test.ts` `TD17 after a change each piece has its own totals` | yes - at Component level only |
| C18 | `transaction-details-edit-and-delete.component.test.ts` `TD18 after settlements each piece has its own last instalment` | yes - at Component level only |
| C19 | `transaction-details-edit-and-delete.component.test.ts` `TD19 an ended series counts up to its last remaining instalment` | yes - at Component level only |
| C20 | `transaction-details-edit-and-delete.component.test.ts` `TD20 one-offs, former occurrences and open series have no totals` | yes |
| C21 | `transaction-details-edit-and-delete.component.test.ts` `TD21 notes come back exactly as entered`, `TD21 no notes returns null` | yes |
| C22 | `transaction-details-edit-and-delete.component.test.ts` `TD22 accepts notes of 2000 characters`, `TD22 rejects notes of 2001 characters`, `TD22 accepts notes of 2000 emoji` | no - the check claims the 2000-emoji case on `POST` and on `PATCH`; the emoji test sends only `POST`, and no Unit test of `notesSchema` holds the boundary |
| C23 | `transaction-details-edit-and-delete.component.test.ts` `TD23 rejects notes that are not a string` | yes |
| C24 | `transaction-details-edit-and-delete.component.test.ts` `TD24 empty or blank notes are stored as no notes` | yes |
| C25 | `transaction-details-edit-and-delete.component.test.ts` `TD25 each piece keeps its own copy of the notes` | yes |
| C26 | `transaction-details-edit-and-delete.component.test.ts` `TD26 deleting a one-off removes it` | yes |
| C27 | `transaction-details-edit-and-delete.component.test.ts` `TD27 ending a series removes its own piece from the date and keeps the rest` | yes |
| C28 | `transaction.migration.test.ts` `TD28 deletes the settlements of series and keeps those of one-offs` | yes |
| C29 | `TransactionDetails.test.tsx` `TD29 Show details shows every field and the totals of an instalment`, `TD29 a monthly entry shows Repeats Monthly and no totals, and Hide details hides them` | yes |
| C30 | `TransactionDetails.test.tsx` `TD30 Edit opens the form with the current values` | yes |
| C31 | `TransactionDetails.test.tsx` `TD31 the form says what a change reaches` | yes - the settled case of the "only" wording is not exercised, but a settled occurrence is always a one-off now |
| C32 | `TransactionDetails.test.tsx` `TD32 Save sends only the changed fields and refreshes`, `TD32 a refused save shows the API detail and keeps the form` | yes |
| C33 | `TransactionDetails.test.tsx` `TD33 Delete asks first and removes the one-off`, `TD33 Cancel keeps the one-off` | yes |
| C34 | `TransactionDetails.test.tsx` `TD34 End series from here asks first and ends the series`, `TD34 Cancel keeps the series` | yes |
| C35 | `TransactionDetails.test.tsx` `TD35 Quick Add sends the notes` | yes |
| C36 | `TransactionDetails.test.tsx` `TD36 the Recurring marker follows series` | yes - the former instalment carries `instalment`, so the old `recurrence \|\| instalment` rule fails it |
| C37 | `TransactionDetails.test.tsx` `TD37 notes keep their line breaks` | yes - asserts the text with `\n` and the `whitespace-pre-line` class, the most jsdom can show |
| C38 | walk at 375 px (`proofs.md`, Walked) | yes |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| C8's test does not hold AC 8: deleting the `laterRevisions` copy in `TransactionService.settle` leaves TD8 green | TD8 creates the 2027-03-05 change with `PATCH`; since this feature that is a split (C10), so the piece settled on 2027-01-05 already ends at 2027-03-05 and has no later revision. Verifier probe: "Condo fees", `PATCH` 2027-03-05 to 500, then `PATCH` 2027-01-05 to 460 → 2027-03-05 stays 500 (separate piece), confirming no planned revision exists after an edit. A planned change inside one piece now exists only in data written before this feature | seed the planned change as a revision row (as the service test C35 does with `repository.revisions.push`, or a direct insert in an integration test), then settle 2027-01-05 and assert 2027-03-05 is 500 and shares the 2027-02-05 `transactionId` | cb16892 - TD8 is now a unit test (`transaction.split.test.ts`) over a revision seeded inside one piece; C8 |
| C22 claims the 2000-emoji case on `PATCH` but the test sends it only on `POST` | `TD22 accepts notes of 2000 emoji` calls `create` only. Verifier probe at HEAD: `PATCH` with 2000 emoji → 200, 2001 emoji → 400, so the code holds; the test does not | add the `PATCH` case (2000 emoji accepted, 2001 emoji refused) | cb16892 - TD22 emoji test also sends `PATCH` with 2000 emoji; C22 |
| Business rules and field boundaries are proven only at Component level; testing.md puts each service branch at Unit (service with mock repository) and Zod field boundaries at Unit on the schema, with Component proving HTTP wiring once per error type. The plan's Shape also says the rules are "reached by its unit tests (mock repository)" | no service unit test calls `settle` on a series and asserts the split pieces, `totalsOf` (C16-C19), `nextDate`, the `editOccurrence` split branch, or notes copying; no test of `notesSchema` exists (`grep notesSchema` in `__test__` finds none). The edited service tests only adapt old cases to new ids | add service Unit tests for the split on settle (middle, first, last, open end, month-end anchor), the split on edit, totals per piece and after an end, and notes copy; add a `transaction.dto` Unit test for `notesSchema` (2000/2001, emoji, non-string, blank → null) | cb16892 - unit tests in `transaction.split.test.ts` for the split on settle and edit, totals, ending a piece and `notesSchema`; C1-C27 keep their component proofs |
| A `PATCH` whose value equals the current one still splits the series, against AC 10 ("WHEN a field other than `notes` is changed") | Verifier probe: monthly "Condo fees" 450 from 2026-11-05, `PATCH` 2027-01-05 `{ amount: "450" }` → 200, and 2027-02-05 now has a new `transactionId`. After that, a notes-only change on 2027-02-05 no longer reaches 2026-11-05 (AC 9 broken for the owner by a no-op). The web sends only changed fields, but the API is the rule holder (AD-006) | in `editOccurrence`, drop patch fields equal to the values in force (`valuesOn`/settlement) before deciding to split; add a test that an unchanged value keeps one `transactionId` | cb16892 - `editOccurrence` drops fields equal to the current values before deciding; unit test "a value sent unchanged neither changes nor splits the series"; C9, C10 |
| The edit form offers "Uncategorized" and "Unassigned", which the API always refuses | `TransactionDetails.tsx` category/account selects have an empty option; choosing it sends `categoryId: ""` / `accountId: ""`, and `updateTransactionSchema` uses `referenceSchema` (`min(1)`) → 400 "categoryId is required". No test covers it | offer the empty option only when the occurrence has no category/account (so it cannot be chosen as a change), or omit the field when empty; add a page test | cb16892 - the empty options are disabled; page test "the edit form offers no empty Category or Account the API would refuse"; C30 |
