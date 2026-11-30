# Return to the Current Month

> Read this PRD and take the bet as settled. Do not re-derive it.
> Status: confirmed by tghcastro, 2026-11-30

## Situation

- Effort: in steady use. The owner reviews and enters transactions month by month on the transactions page.
- Decision: committed by tghcastro, 2026-11-29, in Linear [CAP-26](https://linear.app/tghcastro/issue/CAP-26/return-to-the-current-month) (High priority, milestone V2 - Improvements).
- In flight: the month navigation bar (previous and next month, month and year selectors) is the precedent and stays as it is; this adds one control to it.
- At stake: cheap to undo. It is a usability rule on the page only; no stored data and no business rule change.

## Problem

Pain. After looking at a past or future month, the owner has to click "previous" or "next" once per month, or change both the month and the year selectors, to get back to the month they are living in.

Unmeasured: there is no count of how often this happens. The owner's example: from March 2027 back to November 2026 takes four clicks or two selections, where it should take one.

## Success

- Worked if: from the release that includes this, the owner gets back to the current month in one click from any month.
- Going wrong: the button shows a month other than the one on the owner's device, or it clears the filters the owner had set.

## Boundary

In: a "Current month" control in the month navigation bar of the transactions page.

Out:
- Scrolling the list to today's date - decided by the owner on 2026-11-30: only the month changes.
- Any notion of "current month" on the server - this is a usability rule of the page, not a business rule.

Unchanged:
- Previous and next month, and the month and year selectors, work as today.
- Which transactions and balances a month shows.

## Journey

| State | What should happen | Person sees |
|---|---|---|
| Another month is shown (example: today is 26 November 2026, the page shows March 2027) | One click on "Current month" shows the month and year of the device's local date. | November 2026: its list, its balances, and the month and year selectors set to November and 2026 |
| Category or account filters are active | Switching to the current month keeps them. | The current month, filtered the same way as before |
| The current month is already shown | The control cannot be used. | "Current month" disabled |
| The page stays open past the end of the month (example: opened on 30 November, still showing November on 1 December) | "Current month" means the month of the device's local date at that moment, so it is enabled again and shows the new month. | "Current month" enabled; one click shows December |
