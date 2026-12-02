# Transfers Between Accounts verification

**Verdict**: PASS - the 2 findings below are closed at 35c0242 (builder; no second Verifier, per verify.md)
**Proofs**: `proofs.md` at 35c0242; the Verifier judged 1730c27
**Verifier**: independent sub-agent (author != verifier)

Diff range `e2e54fe..HEAD` (HEAD `1730c27`; code in `568d359` and `e5c27fa`, `1730c27` changed only `.specs/`).

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `transfers-between-accounts.component.test.ts` `TR1 creating a transfer returns kind transfer with both accounts as one transaction` | yes - `toMatchObject` on kind and both accounts, and the month's set of `transactionId` is exactly the created id |
| C2 | `transfers-between-accounts.component.test.ts` `TR2 the same account on create is refused`, `TR2 editing a transfer to the same account is refused and leaves it unchanged` | yes - status, exact `detail`, empty month / both sides unchanged; only the destination-side edit is exercised (a source edit `accountId: <Cash>` and a settled occurrence edit were tried by the Verifier and are refused at HEAD) |
| C3 | `transfers-between-accounts.component.test.ts` `TR3 a transfer without destination or with a type, and an entry with a destination, are refused` | yes - each of the three bodies `400`, month empty; asserts status only, not which rule refused |
| C4 | `transfers-between-accounts.component.test.ts` `TR4 a monthly transfer lists both sides every month` | yes - exact `[accountId, type]` pairs in March 2027, April 2027, March 2030 |
| C5 | `transfers-between-accounts.component.test.ts` `TR5 an instalment transfer lists both sides for ten months and none after` | yes - amount and instalment 1/10 on both sides, 10/10 in December, `[]` in January 2028 |
| C6 | `Transfers.test.tsx` `TR6 choosing Transfer asks for a destination account and sends both accounts` | yes - no "Destination account" before, `toEqual` on the posted body (kind, both accounts, no `type`) |
| C7 | `Transfers.test.tsx` `TR7 the same account in the form sends nothing and shows the message` | yes - message shown, `posted` is `[]` |
| C8 | `transfers-between-accounts.component.test.ts` `TR8 a transfer is listed as a source side and a destination side` | yes - shared fields and each side's type, account and `transfer` |
| C9 | `transfers-between-accounts.component.test.ts` `TR9 a normal transaction is listed with kind entry and no transfer` | yes |
| C10 | `Transfers.test.tsx` `TR10 the page shows Transfer to and Transfer from as two rows` | yes - two distinct rows, each label inside its own row |
| C11 | `transfers-between-accounts.component.test.ts` `TR11 an account filter lists only its side and a category filter lists both` | yes - exact arrays for both filters |
| C12 | `transfers-between-accounts.component.test.ts` `TR12 without filters the totals leave the transfer out` | yes - `toEqual` on days and totals |
| C13 | `transfers-between-accounts.component.test.ts` `TR13 a one-account filter counts its side and carries it over` | yes - exact totals per account, April carry-over |
| C14 | `transfers-between-accounts.component.test.ts` `TR14 selecting both accounts counts each side as its type` | yes |
| C15 | `transfers-between-accounts.component.test.ts` `TR15 a category filter starts at zero and hides the totals` | yes |
| C16 | `transfers-between-accounts.component.test.ts` `TR16 settling settles both sides, at the amount given` | yes - status and `180` on both sides, Bank final `2820` |
| C17 | `transfers-between-accounts.component.test.ts` `TR17 settling an occurrence of a transfer series keeps the one-off and the later piece as transfers` | yes - for a recurring series only; AC 17 also names instalments (the Verifier settled instalment 3 of 10 at HEAD: both sides settled, June piece still a transfer 4/10, none in January 2028) |
| C18 | `transfers-between-accounts.component.test.ts` `TR18 undoing a settlement returns both sides to forecast` | yes |
| C19 | `transfers-between-accounts.component.test.ts` `TR19 editing a one-off transfer changes both sides`, `TR19 editing an occurrence of a transfer series splits it and keeps both sides`, `TR19 moving an occurrence of a transfer series keeps both sides` | yes |
| C20 | `transfers-between-accounts.component.test.ts` `TR20 ending a transfer series removes both sides from that date` | yes |
| C21 | `transfers-between-accounts.component.test.ts` `TR21 deleting a one-off transfer removes both sides` | yes |
| C22 | `Transfers.test.tsx` `TR22 Delete on a transfer asks the transfer confirmation and deletes on confirm`, `TR22 End series on a transfer asks the transfer confirmation`, `TR22 cancelling the transfer confirmation sends nothing` | yes - exact dialog texts and the one `DELETE` sent; cancel is exercised on Delete only |
| C23 | `Transfers.test.tsx` `TR23 the details of a transfer show From and To`, `TR23 editing a transfer offers the destination account and refuses the same account` | yes - From/To on both sides, no Type field, same-account message with nothing sent, then exactly `{ destinationAccountId: 'wallet' }` |
| C24 | `Transfers.test.tsx` `TR24 settling one side settles the transfer and both rows show it` | yes - one `PUT` to the transaction's settlement; both rows' settled state comes from the mock, which is right for the web layer |
| C25 | `transfers-between-accounts.component.test.ts` `TR25 deleting the destination account keeps both sides`, `TR25 deleting the source account keeps both sides` | yes |
| C26 | `Transfers.test.tsx` `TR26 a side whose other account was deleted shows No account` | yes |
| C27 | `transfers-between-accounts.component.test.ts` `TR27 deleting the category keeps both sides with no category` | yes |
| C28 | `backup.integration.test.ts` `TR28 a backup and restore keeps a transfer` | yes - asserts the restored rows (kind, both accounts on the revision), not the listed month AC 28 names; the restore copies the whole database, so the rows decide the listing |
| C30 | `transfers-between-accounts.component.test.ts` `TR30 editing refuses a type on a transfer and a destination on an entry` | yes - appended by the builder for F1 |
| C31 | `transfers-between-accounts.component.test.ts` `TR31 a destination account that is unknown or of another user is refused` | yes - appended by the builder for F2 |
| C29 | `transfer.migration.test.ts` `TR29 migration 0006 makes every existing transaction an entry with no destination` | yes - migrated to 0005 (`migrationsUpTo(6)`), then 0006; exact rows on all three tables |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| F1 - The PATCH refusals of `type` on a transfer and `destinationAccountId` on an entry (plan `## Surface`, PATCH `400`) have no check and no test; Coverage maps PATCH `400` to C2 only | `TransactionService.requireValidKindPatch` (`transaction.service.ts`) holds both rules; no test in the diff sends either body. Deleting the `type` guard lets `PATCH .../occurrences/2027-03-10 { type: "receipt" }` store the transfer's source side as a receipt, so March lists Bank `receipt` and Cash `receipt` (both +200) and every account-filtered total is wrong, with all 450 node tests still green. At HEAD the Verifier's example gets `400 type must not be sent for a transfer` and `400 destinationAccountId is only for a transfer` | add a check for AC 3 on edit and a component test in `transfers-between-accounts.component.test.ts`: PATCH a transfer with `{ type: "receipt" }` and PATCH "Salary" with `{ destinationAccountId: <Cash> }`, each `400` with its message, and the month listed unchanged | 35c0242 - appended C30, test `TR30 editing refuses a type on a transfer and a destination on an entry` |
| F2 - Refusing a `destinationAccountId` that is unknown or belongs to another user is not tested, although Swept (authorization) names it as covered by "C3 shape" | C3's test sends a missing destination, a `type` and an entry with a destination; none sends a foreign or unknown destination. If `requireOwnReferences` lost its new `destinationAccountId` branch, the foreign-key check still passes for Bob's account, so Alice could create a transfer into Bob's account and no test would fail. At HEAD the Verifier's example (`destinationAccountId` = Bob's account on POST and on PATCH, and `"nope"` on POST) gets `400 destinationAccountId must be an existing one of yours` | add a component test: POST a transfer and PATCH a transfer with another user's account as `destinationAccountId` (and an unknown id on POST), each `400`, nothing stored or changed; name it in the authorization line of Swept | 35c0242 - appended C31, test `TR31 a destination account that is unknown or of another user is refused`; Swept authorization names C31 |

Own examples run at HEAD (throwaway vitest file in the scratchpad, not committed), all holding:
same-account refusal on a source edit, on a both-accounts edit, and on a settled occurrence;
editing a settled transfer's destination to a third account moves both sides at `180`;
unfiltered April after the March background (totals `0`, final `2500`); a Wallet filter lists nothing;
unfiltered totals with the destination account deleted (`3000`/`500`/`2500`); settling instalment 3 of 10;
a destination change from May on a monthly transfer survives settling April;
a daily transfer of 1.00 (62 sides in March, unfiltered totals `0`, Bank final in April `-61`).
