# Settle With a Different Amount verification

**Verdict**: FAIL
**Proofs**: `proofs.md` at 80d3d01
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `TransactionsPage.test.tsx` `SD1 one click settles with no amount and opens no amount entry` | yes - asserts the sent body is exactly `[{}]` and no "Settled amount" field |
| C2 | `TransactionsPage.test.tsx` `SD2 opens the Settled amount field filled with the forecast amount 60` / `100.35` | yes - `toHaveValue` on both forecasts, Confirm and Cancel present |
| C3 | `TransactionsPage.test.tsx` `SD3 Confirm without a change settles with the forecast amount and closes the entry` | yes - body `[{ amount: '60' }]`, field gone |
| C4 | `TransactionsPage.test.tsx` `SD4 Confirm with 72.35 settles with 72.35 and shows the row settled at -72.35` | yes - body `[{ amount: '72.35' }]`, `-72.35` within the settled row, `-60.00` gone |
| C5 | `TransactionsPage.test.tsx` `SD5 rejects "<value>" ...` (6 cases) and `SD5 accepts 999999999999.9999` | yes - exact message per value, field keeps the value, no PUT, row still forecast; upper bound sent verbatim |
| C6 | `TransactionsPage.test.tsx` `SD6 Cancel closes the entry, sends nothing and keeps the forecast` | yes - after typing 72.35, field gone, `sent` empty, row shows `-60.00` with "Mark as settled" |
| C7 | `TransactionsPage.test.tsx` `SD7 shows the API message and keeps the forecast when the settlement is rejected` | yes - 409 detail shown, "Mark as settled" remains |
| C8 | `TransactionsPage.test.tsx` `SD8 a settled occurrence offers no different amount` | yes - control absent within the settled row, present within the forecast row |
| C9 | `settle-with-a-different-amount.component.test.ts` `SD9 December settled at 72.35 lists 72.35 and January keeps 60` | yes |
| C10 | `settle-with-a-different-amount.component.test.ts` `SD10 the balance uses 72.35 in December and carries it into January` | yes - day balance, all four December totals with `toEqual`, January debits/net/final `-132.35` |
| C11 | `settle-with-a-different-amount.component.test.ts` `SD11 undoing the December settlement brings back 60 and its balance` | yes - also checks January final `-120` |
| C12 | `settle-with-a-different-amount.component.test.ts` `SD12 rejects amount <value> with 400 and keeps the forecast` (4 cases) and `SD12 accepts amount 999999999999.9999` | partly - the 4 named values and the bound hold; the criterion's "not a decimal string" class has no case (see Findings) |
| C13 | `settle-with-a-different-amount.component.test.ts` `SD13 a settlement with no amount uses the forecast amount` | yes |
| C14 | `settle-with-a-different-amount.component.test.ts` `SD14 rejects amount <value> with 400 and keeps the forecast` (JSON number, `"abc"`, `"72,35"`) | appended by the builder for finding 1; proof green in `proofs.md` |
| C15 | `TransactionsPage.test.tsx` `SD15 settling another row keeps the open entry and its typed amount` | appended by the builder for finding 2; proof green in `proofs.md` |
| C16 | `TransactionsPage.test.tsx` `SD16 Confirm sends one settle request while the first is pending` | appended by the builder for finding 3; proof green in `proofs.md` |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| C12 does not test AC 12's "not a decimal string" class: no case sends a non-string or a non-decimal string, so dropping the string or regex rule from the API would leave every C12 test green | `settle-with-a-different-amount.component.test.ts:123` - `it.each(['0', '-1', '1.12345', '1234567890123'])`, all decimal-shaped strings. Verifier probe at 80d3d01: `72.35` (JSON number) -> 400 "amount must be a string", `"1e3"` / `"72,35"` / `" 72.35 "` -> 400, occurrence stays `forecast` 60 (behavior holds today, no test pins it) | add SD12 cases for a JSON number (`72.35`) and a non-decimal string (`"abc"`), each asserting 400 and December still `forecast` at `60` | ce57f05 C14 |
| Any settle or unsettle success closes an open amount entry, even on another row, and discards the typed amount; no test covers this rule the diff added | `TransactionsPage.tsx` `onSuccess: () => setEntering(null)` on the shared `settle` mutation. Verifier probe: entry open on row A with `5` typed, one-click "Mark as settled" on row B -> row A's "Settled amount" field is gone | either close the entry only when the settled occurrence is the one being entered (e.g. in `onConfirm`'s own `onSuccess`), or keep the behavior and pin it with a page test | ce57f05 C15 |
| The double-submit guard (Confirm disabled while the settle request is pending) has no test | `SettleAmount.tsx` `<Button type="submit" disabled={pending}>`; no test in `TransactionsPage settle with a different amount` holds the request open and asserts Confirm is disabled or that a second click sends nothing | add a page test with a delayed MSW handler: click Confirm twice, assert one PUT | ce57f05 C16 |

Probed with throwaway tests at 80d3d01 (deleted, not committed): page and API amount rule with ` 72.35 `, `72,35`, `1e3`, `.5`, `5.`, `0.00001` (all rejected with the decimal message, nothing sent / 400), `72.350`, `0072.35`, `000000000000072.35` (accepted, normalized to `72.35`), `0.0001` (accepted; balance debits `0.0001`). All consistent with the plan's rule.
