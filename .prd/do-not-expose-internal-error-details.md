# Do Not Expose Internal Error Details

> Read this PRD and take the bet as settled. Do not re-derive it.
> Status: confirmed by tghcastro, 2026-11-29

## Situation

- Effort: in steady use. The app runs in production and holds the owner's real financial records.
- Decision: committed by tghcastro, 2026-11-29, in Linear [CAP-23](https://linear.app/tghcastro/issue/CAP-23/do-not-expose-internal-error-details) (High priority).
- In flight: the project's logging rules already define structured logs with request context; this PRD follows them. How the API answers expected errors stays as it is.
- At stake: cheap to undo. Only how failures are reported changes; no stored data changes.

## Problem

Pain. When something unexpected fails, the API answers with the internal error message and the name of the error type, and the error is written as a plain console message outside the structured logs. Anyone who sees the response learns how the app is built and what broke, and the owner, the only one who has to investigate, has no reliable way to find the failure in the logs.

Unmeasured: there is no count of unexpected failures or of who has seen their responses. The owner's rule is the basis: the API never describes an unexpected error to the caller; the server logs it.

## Success

- Worked if: from the release that includes this, no unexpected failure shows its internal message, error type or stack trace to the caller, and the owner finds the cause of a failure in the logs from the reference it showed, without searching by time.
- Going wrong: a response still carries internal detail, a client mistake (bad JSON, a body that is too large) comes back as a server failure, or a log line holds a password, token or financial detail.
- Review: the first unexpected failure the owner investigates after the release - tghcastro.

## Boundary

In: how the API answers and logs errors it does not expect; a reference shown to the person that matches the log entry; the web app showing that reference with its generic error.

Out:
- Alerts or notifications when a failure happens - not asked for; the logs are the record.
- Where logs are stored and for how long - unchanged by this work.
- A reference on expected errors (validation, not found, conflict) - their own message is enough.

Unchanged:
- Expected errors keep their status and message.
- Requests that succeed behave as before.

## Journey

| State | What should happen | Person sees |
|---|---|---|
| Unexpected failure (example: the database fails while listing transactions) | The answer is `500` with a generic message and a reference. The full error, with its cause, is written to the structured logs with the same reference. | `500` "Something went wrong" with the reference; no error type, internal message or stack trace |
| Unexpected failure seen in the web app | The web app shows its generic error with the reference from the answer. | A generic error message and the reference |
| Owner investigates a failure | The reference the person saw finds the matching log entry with the full error. | The full error in the logs |
| Validation error (a bad field) | Unchanged: `400` with the field message. | The same message as today |
| Not found or conflict | Unchanged: `404` or `409` with their message. | The same message as today |
| Malformed JSON or a request body that is too large | A clear client error (`400` or `413`), never a `500`. | A message saying the request was malformed or too large |
| Any error written to the logs | The log entry never holds passwords, tokens, cookies, full request bodies, amounts or other financial details. | - |
