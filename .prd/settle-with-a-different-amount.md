# Settle With a Different Amount

> Read this PRD and take the bet as settled. Do not re-derive it.
> Status: confirmed by tghcastro, 2026-11-30

## Situation

- Effort: in active construction
- Decision: committed by tghcastro, 2026-11-25, in CAP-10 (Capital Care MVP milestone). The [Transactions PRD](./transactions.md) already promised it: "Paid amount differs from forecast".
- In flight: this follows the settle behaviour in the [Transactions PRD](./transactions.md), and balances follow the [Monthly Balance PRD](./monthly-balance.md). It only adds a way to enter the real amount on the transactions page. Editing a transaction or an occurrence stays as it is.
- At stake: cheap to undo. It changes only how the page settles. There is one user, and undoing a settlement already brings the forecast back.

## Problem

Construction. A bill can differ from its forecast: electricity is forecast at 60.00 and the December bill is 72.35. The transactions page always settles an entry at its forecast amount, so after settling, the balance on the page no longer matches the real account. The owner then has to fix the entry by hand, or live with a balance that drifts. That gets in the way of the cutover goal in the Transactions PRD: running one full month on this tool alone, checking each entry against the real account as it is settled.

Unmeasured: there is no usage data on how often a bill differs from its forecast. In the owner's judgment most entries are settled at the forecast amount and a few each month are not.

## Success

- Worked if: in the first full month after cutover, every entry that differed from its forecast is settled at the real amount on the page, and the Final available balance matches the real account with no fix by hand.
- Going wrong: the owner edits a transaction after settling it to correct the amount, or finds a balance that differs from the real account for a reason other than an unsettled forecast.
- Review: end of the first full month after cutover - tghcastro.

## Boundary

In: settling a forecast occurrence on the transactions page, at the forecast amount or at a different amount, for one-off, recurring and instalment entries, and undoing that settlement.

Out:
- Changing the forecast of future occurrences while settling - a different amount applies to that occurrence only. To change the forecast, the owner edits the transaction.
- Changing the date, description, Category or Account while settling - only the amount can differ.
- Settling several entries at once - not needed for the cutover.

Unchanged:
- Settling at the forecast amount stays a single click.
- Nothing is ever settled automatically.
- Editing a settled occurrence works as the Transactions PRD defines it.
- Amount rules stay as they are everywhere else: greater than zero, up to 12 integer digits and 4 decimals.

## Journey

| State | What should happen | Person sees |
|---|---|---|
| Settle at the forecast amount | One click settles the occurrence at its forecast amount, as today. | The entry shown as settled with its forecast amount |
| Start settling at a different amount | A separate, deliberate action from the one-click settle. It opens the amount already filled with the occurrence's forecast amount. | The amount field filled with the forecast amount |
| Confirm without changing the amount | The occurrence is settled at the forecast amount. | The entry settled with its forecast amount |
| Confirm with a different amount | The occurrence is settled at the entered amount. Only that occurrence changes. | The entry settled with the entered amount; other occurrences keep their own amounts |
| Invalid amount (zero, negative, empty, too many integer digits or decimals) | Nothing is saved. The amount entry stays open with a message saying what is wrong. | A message next to the amount; the entry still a forecast |
| Cancel or walk away while entering an amount | Nothing is settled and nothing changes. | The entry still a forecast with its amount unchanged |
| Balances after settling at a different amount | The day balance, Monthly net total and Final available balance of that month use the settled amount, and later months carry it over. | Balances that reflect the real amount |
| Recurring entry settled at a different amount | Example: electricity forecast at 60.00, December settled at 72.35. | December shows 72.35; January still shows 60.00 |
| Undo a settlement made at a different amount | The occurrence goes back to a forecast with the amount it had before settling. Balances follow. | The entry as a forecast with its forecast amount |
