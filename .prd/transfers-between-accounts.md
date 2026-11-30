# Transfers Between Accounts

> Read this PRD and take the bet as settled. Do not re-derive it.
> Status: confirmed by tghcastro, 2026-11-30

## Situation

- Effort: in active construction
- Decision: committed by tghcastro, 2026-11-29, in CAP-11 (Capital Care MVP milestone). The [Monthly Balance PRD](./monthly-balance.md) left transfers as a separate, later feature.
- In flight: a transfer follows the [Transactions PRD](./transactions.md) for dates, forecast and settled states, recurrence and instalments; balances follow the [Monthly Balance PRD](./monthly-balance.md); settling follows the [Settle With a Different Amount PRD](./settle-with-a-different-amount.md). Category and account management stay as they are.
- At stake: cheap to undo. There is one user, and balances are derived from the recorded entries.

## Problem

Construction and absence. Moving money between the owner's own accounts (for example, from Bank to Cash, or 100.00 a month for 10 months between two accounts) has no single operation today. The owner records a Debit in one account and a Receipt in the other. That inflates Total received and Total debits every time money moves, although no money came in or went out. Nothing keeps the two entries consistent: editing, settling or deleting one leaves the other unchanged.

The owner sees a transfer as two mirrored entries: the same date, description, category, amount and status, a Debit in the source account and a Receipt in the destination account. Only the account and the type differ.

Unmeasured: there is no usage data on how often money moves between accounts. This is the owner's own judgment from using the tool.

## Success

- Worked if: from the cutover month on, every move between the owner's accounts is recorded as a single transfer, and no month's Total received or Total debits without filters includes one.
- Going wrong: the owner edits or settles one side and finds the other side out of step, or goes back to recording two separate entries.
- Review: end of the first full month after cutover - tghcastro.

## Boundary

In: one-off, recurring and instalment transfers. Creating, editing, deleting, settling (at the forecast or a different amount) and undoing a settlement, always on both sides. How transfers appear in the month list, the running balance and the summary totals, with and without account and category filters. Deleting an account or a category that a transfer uses. A confirmation in the web interface before a transfer is deleted.

Out:
- Turning an existing Debit and Receipt pair into a transfer, or a transfer back into two separate entries - the owner starts fresh at cutover, so there is nothing to convert.
- Settling, editing or deleting one side alone - both sides always change together.
- Different amounts on each side, or transfers between currencies - accounts have no currency.
- Reports and charts - not needed for parity with the old tool.

Unchanged: normal transactions and their rules; how categories and accounts are managed; the summary labels ("Total received", "Total debits", "Monthly net total", "Final available balance"); the money format.

## Journey

| State | What should happen | Person sees |
|---|---|---|
| Create a one-off transfer | The owner enters a date, description, category (chosen from their categories), amount, source account and destination account. It is recorded as two mirrored sides: a Debit in the source account and a Receipt in the destination account, with the same date, description, category and amount. It starts as a forecast. | Both sides in their month, each marked as a transfer |
| Source and destination are the same account | The transfer is refused, on create and on edit. | A message that the two accounts must be different |
| Create a recurring transfer (Daily, Weekly, Monthly or Annually) | It repeats with no end, like a recurring transaction. Each occurrence has both sides. | Both sides in every month the transfer applies to |
| Create an instalment transfer | Same rules as an instalment transaction: current occurrence number, total number of occurrences and value per instalment. Each occurrence has both sides. | Both sides of each occurrence in its month, with its number and the total |
| Month list | Each side is shown clearly as a transfer and names the other account. | For example, in Bank "Transfer to Cash", and in Cash "Transfer from Bank" |
| Summary without filters | Transfers count in no total: Total received and Total debits leave them out. The running balance, Monthly net total and Final available balance do not change, because the two sides cancel out. | Totals that show only real receipts and debits |
| Summary with an account filter | Each side in the selected accounts counts like a normal entry of its type: the source side in Total debits and the destination side in Total received. The account's running balance, Monthly net total and Final available balance include it and carry over between months. | The account's balance going down (source) or up (destination) by the transfer amount |
| Account filter that selects both accounts of a transfer | Both sides count as their type: the source side in Total debits and the destination side in Total received. The Monthly net total and Final available balance do not change, because the two sides cancel out. | The transfer amount in both Total received and Total debits |
| Category filter | A transfer appears under its category like any transaction, following the existing category filter rules. | The transfer's sides listed under its category |
| Settle a transfer | Both sides are settled together. The owner cannot settle one side alone. | Both sides shown as SETTLED |
| Settle a transfer with a different amount | The real amount applies to both sides of that occurrence, so they stay equal. Other occurrences keep the forecast. | The real amount on both sides in that month |
| Undo a settlement | Both sides go back to forecast together. | Both sides as forecasts again |
| Edit a transfer | The change applies to both sides: date, description, category, amount and accounts. For a recurring or instalment transfer, the Transactions PRD rules apply (a forecast occurrence also changes future occurrences; a settled occurrence changes only itself), on both sides. | Both sides updated |
| Stop a recurring transfer | Future occurrences are removed on both sides. Past occurrences stay as they were. | Nothing from the stop point onward, on either account |
| Delete a transfer | Both sides are deleted. In the web interface the owner confirms first, with a message such as "This transaction is a transfer between accounts. Both sides will be deleted. Do you want to continue?" | Neither side in the list after confirming; nothing changes if the owner cancels |
| An account used by a transfer is deleted | The delete goes ahead as the Account PRD specifies. That side stays, with "No account", and is still shown as a transfer. The other side does not change. | The surviving account's balance unchanged; the other side listed with "No account" |
| A category used by a transfer is deleted | As for transactions: both sides stay, with "No category". | Both sides listed with "No category" |

## Acceptance scenarios

These describe business behaviour only. Boundary and validation checks belong to the implementation checks, not here.

```gherkin
Feature: Transfers between accounts

  Background:
    Given I have these categories:
      | Category |
      | Income   |
      | Savings  |
      | Leisure  |
    And I have these accounts:
      | Account |
      | Bank    |
      | Cash    |
    And I have these transactions:
      | Date       | Description | Category | Account | Amount   | Type    |
      | 2027-03-01 | Salary      | Income   | Bank    | 3,000.00 | Receipt |
      | 2027-03-20 | Restaurant  | Leisure  | Cash    |   500.00 | Debit   |
    And I have this transfer:
      | Date       | Description   | Category | Source | Destination | Amount |
      | 2027-03-10 | Cash for trip | Savings  | Bank   | Cash        | 200.00 |

  Rule: A transfer moves money without counting as income or expense

    Scenario: Summary without filters leaves the transfer out of the totals
      When I view "March 2027"
      Then the Total received is "3,000.00"
      And the Total debits is "500.00"
      And the Monthly net total is "2,500.00"
      And the Final available balance is "2,500.00"

    Scenario: The month list shows both sides as a transfer
      When I view "March 2027"
      Then these entries are listed:
        | Date       | Description   | Account | Amount | Type    | Shown as           |
        | 2027-03-10 | Cash for trip | Bank    | 200.00 | Debit   | Transfer to Cash   |
        | 2027-03-10 | Cash for trip | Cash    | 200.00 | Receipt | Transfer from Bank |

  Rule: With an account filter, the transfer counts in that account

    Scenario: The source account goes down by the transfer amount
      Given I filter by account "Bank"
      When I view "March 2027"
      Then the Total received is "3,000.00"
      And the Total debits is "200.00"
      And the Final available balance is "2,800.00"

    Scenario: The destination account goes up by the transfer amount
      Given I filter by account "Cash"
      When I view "March 2027"
      Then the Total received is "200.00"
      And the Total debits is "500.00"
      And the Final available balance is "-300.00"

    Scenario: Selecting both accounts counts each side as its type
      Given I filter by accounts "Bank" and "Cash"
      When I view "March 2027"
      Then the Total received is "3,200.00"
      And the Total debits is "700.00"
      And the Monthly net total is "2,500.00"
      And the Final available balance is "2,500.00"

  Rule: Every change applies to both sides

    Scenario: Settling with a different amount settles both sides at that amount
      When I settle the transfer "Cash for trip" with the amount "180.00"
      Then both sides are SETTLED with the amount "180.00"
      And with the account filter "Bank" the Final available balance for "March 2027" is "2,820.00"

    Scenario: Deleting a transfer deletes both sides
      When I delete the transfer "Cash for trip" and confirm
      Then no entry "Cash for trip" is listed in "March 2027"
      And with the account filter "Cash" the Final available balance for "March 2027" is "-500.00"

    Scenario: Source and destination must be different
      When I create a transfer from "Bank" to "Bank"
      Then it is refused with a message that the two accounts must be different
```
