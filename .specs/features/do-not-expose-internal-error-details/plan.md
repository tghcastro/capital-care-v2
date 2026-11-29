# Do not expose internal error details

**Approved**: 2026-11-29 - policy: AP-1 - (1) the PRD `.prd/do-not-expose-internal-error-details.md` is confirmed by tghcastro on 2026-11-29; (2) Landing lists no one-way door; (3) no open question: the issue's question is settled by the PRD and the Assumptions are copy and format defaults inside the PRD's journey; (4) no difference from the PRD: every criterion maps to a PRD journey row or boundary line (the Bruno request follows api.md's documentation rule), no new `.specs/STATE.md` decision, no `## Differences from the source` entry

## Problem

When a request fails in a way the code does not expect, the final error handler in
`apps/api/src/app.ts` answers with the error's own message as `detail` and its class name as
`title`, and writes the error with `console.error`, outside the structured pino logs. A malformed
JSON body today answers `400` with `title: "SyntaxError"` and the parser's message. Anyone who sees
the answer learns how the app is built and what broke, and the owner, the only person who has to
investigate, has no reliable way to find the failure in the logs. The PRD gives no count of these
failures; the owner's rule is the basis: the API never describes an unexpected error to the caller,
the server logs it.

When this ships, an unexpected failure answers `500` "Something went wrong" with a reference, the web
app shows that reference, and the owner finds the full error in the structured logs by that
reference. Expected errors and client mistakes keep a clear 4xx answer.

## Shape

This reuses the RFC 7807 Problem Details shape from `docs/tech/definitions/api.md`, the pino logger
`createApp()` already creates (AD-014), the ledger's `DomainError` hierarchy and the shared web API
client's `ApiError`. The rule that decides what an error answers and what it logs runs in a new
error-handling middleware in `apps/api/src/middleware/`, which the component tests in
`apps/api/test/` reach through `createApp()`; the reference shown by the web app is built in
`packages/shared`'s API client, which the web tests reach.

1. request -> `createApp()` (exists) - `express.json({ limit: '100kb' })` and the module routers run as today; a controller answers its expected errors itself, anything else reaches the final handler
2. `errorHandler` (new) in `apps/api/src/middleware/` - classifies the error: a ledger `DomainError` answers its status and message as today; a body-parser error answers `400` (malformed JSON), `413` (too large) or its own 4xx with a fixed client message; anything else is unexpected
3. `errorHandler` (new) - for an unexpected error, creates a random reference, writes one `error` log record through the app's pino logger with the reference, the method, the path and a sanitized error (type, message without SQL parameters, stack frames, code, cause chain), and answers `500` with a generic body and the reference
4. out: Problem Details JSON; the web `createApiClient` (exists) reads `detail` and `reference` and throws `ApiError` whose message is `Something went wrong (reference: <reference>)`, which the page shows in its existing error alert

```mermaid
sequenceDiagram
    participant W as Web createApiClient
    participant A as createApp()
    participant H as errorHandler
    participant L as pino logger
    W->>A: 1. request
    A->>H: 2. error not answered by a controller
    H->>L: 3. error record with reference (unexpected only)
    H-->>W: 4. Problem Details (500 + reference, or 4xx)
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | nothing - no term changes meaning |
| stored data | nothing to migrate |
| readers | the web app reads the new `reference` member through `createApiClient`; every page that shows `error.message` (transactions page, quick add, filter panel) shows the reference with no change of its own. The Bruno collection gains one malformed-JSON request |
| logging | the app logger passed to `createApp()` must also have `error(record, message)`; pino has it, the test fakes add it |

Data: none - no stored data is touched.

## Surface

None of the routes change signature. Every route's unexpected-error and malformed-body answers
change shape:

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| any route, unexpected failure | any | `type`, `title: "Internal Server Error"`, `status`, `detail: "Something went wrong"`, `instance`, `reference` | `500` | anyone; same as today |
| any route with a JSON body | malformed JSON / body over 100kb | `type`, `title`, `status`, `detail`, `instance` | `400` / `413` | anyone; same as today |

## Landing

None - the `reference` member is an RFC 7807 extension read only by this repository's web client,
and nothing is stored or added as a dependency (`node:crypto` `randomUUID` is built in); every part
is undone by a refactor.

- Nothing else in this change is hard to reverse

## Criteria

### S1: An unexpected failure answers generically and is logged with a reference (P1)

The caller sees `500` "Something went wrong" with a reference; the logs hold the full error under the
same reference.

**Acceptance Criteria**

1. IF a request fails with an error that is neither a ledger `DomainError` nor a body-parser client error THEN the system SHALL answer `500` with JSON `{ type: "about:blank", title: "Internal Server Error", status: 500, detail: "Something went wrong", instance: <request url>, reference: <UUID> }`
   - the database is closed while `GET /transactions?month=2026-11` runs → `500` with that body; a route throws `class KaboomError` with message `secret-internal-detail` → the body contains neither `secret-internal-detail`, `KaboomError` nor a stack frame (`    at `)
2. WHEN an unexpected error answers `500` THEN the system SHALL write exactly one log record at level `error` through the app logger, holding the same `reference` as the response, the request `method`, the request `path` without its query string, and `err` with the error's `type`, `message`, `stack` frames and its `cause` (same fields, nested)
   - `KaboomError("secret-internal-detail")` with cause `Error("disk I/O error")` → record `err.type` `KaboomError`, `err.message` `secret-internal-detail`, `err.cause.message` `disk I/O error`
3. The system SHALL give each unexpected failure its own reference
   - two failing requests → two different references, each matching its own log record
4. The system SHALL NOT write the unexpected error with `console.error` (or any `console` method)
5. IF an unexpected error's message carries the parameters of a failed database query (`Failed query: <sql>\nparams: <values>`) THEN the log record SHALL keep the SQL text and drop the parameter values, in the message and in the stack
   - `Failed query: insert into transactions ... \nparams: 12345,Salary` → the record contains `Failed query: insert into transactions` and contains neither `12345` nor `Salary`
6. The error log record SHALL NOT hold the request body, the request headers (`Authorization`, `Cookie`, `X-User-Id`) or the query string values
   - a failing `POST` with body `{"password":"hunter2","amount":"987.65"}`, header `Authorization: Bearer tok-abc` and `?secret=q-123` → the serialized record contains none of `hunter2`, `987.65`, `tok-abc`, `q-123`

### S2: Expected errors keep their answer (P1)

**Acceptance Criteria**

7. WHEN a request fails with an expected error THEN the system SHALL answer the same status and body as before this change, with no `reference` member and no error log record
   - `POST /categories` with `name: ""` → `400` `{ type: "ValidationError", detail: "name is required" }`; `GET /categories/<unknown id>` → `404` type `NotFoundError`; a duplicate category name → `409` type `ConflictError`; no `X-User-Id` → `401`
8. IF a ledger `DomainError` reaches the final handler THEN the system SHALL answer its `statusCode` with `title` its class name and `detail` its message, as today, with no `reference` and no error log record
   - `NotFoundError("Category not found")` thrown by a route → `404` `title: "NotFoundError"`, `detail: "Category not found"`

### S3: Client mistakes get a clear client error (P1)

**Acceptance Criteria**

9. IF a request body is not valid JSON THEN the system SHALL answer `400` with `title: "Bad Request"` and `detail: "The request body is not valid JSON"`, with no parser message, no `SyntaxError`, no `reference` and no error log record
   - `{"name":` → `400`; `{"name": "x",}` → `400`
10. IF a request body is larger than 100kb THEN the system SHALL answer `413` with `title: "Payload Too Large"` and `detail: "The request body is too large"`, with no `reference` and no error log record
    - a 101kb body → `413`; a 99kb body → not `413` (the route's own answer)
11. IF body-parser rejects a request with another 4xx (for example an unsupported charset, `415`) THEN the system SHALL answer that status with `detail: "The request could not be read"` and no parser message, `reference` or error log record

### S4: The web app shows the reference (P2)

**Acceptance Criteria**

12. WHEN the API answers an error with a `reference` THEN the web API client SHALL throw `ApiError` with `status` the response status, `reference` the reference, and message `Something went wrong (reference: <reference>)`
    - `500 { detail: "Something went wrong", reference: "abc-123" }` → message `Something went wrong (reference: abc-123)`
13. WHEN the API answers an error without a `reference` THEN the web API client SHALL keep today's message: the `detail`, or `Something went wrong` when there is none
14. WHEN loading the transactions page fails with `500` and a reference THEN the page SHALL show `Something went wrong (reference: <reference>)` in its error alert

### S5: The API collection covers the malformed body (P3)

**Acceptance Criteria**

15. The Bruno collection SHALL have a request that sends malformed JSON to `POST /categories` and asserts `400` with `detail` `The request body is not valid JSON`

## Out of scope

| Excluded | Why |
| --- | --- |
| alerts or notifications on failure | PRD: not asked for; the logs are the record |
| where logs are stored and for how long | PRD: unchanged by this work |
| a reference on expected errors | PRD: their own message is enough |
| a request-id middleware with `AsyncLocalStorage` for every log line | `logging.md` describes it but nothing builds it yet; the reference on the error record is what the PRD needs |
| changing how controllers answer their expected errors | PRD: expected errors keep their status and message |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| reference format | a random UUID (`crypto.randomUUID()`) | unique without coordination, reveals nothing, no dependency | n |
| response member name | `reference`, an RFC 7807 extension member | matches the PRD's word; RFC 7807 allows extension members | n |
| client error copy | `The request body is not valid JSON`, `The request body is too large`, `The request could not be read` | the PRD asks for "a message saying the request was malformed or too large" | n |
| how the web shows the reference | appended to the generic message: `Something went wrong (reference: <id>)` | every existing error alert shows it with no per-page change | n |

**Open questions:** none - all resolved or logged above. The issue's question "Should the response carry an identifier that matches the log entry?" is settled by the confirmed PRD: yes, a reference.

## Differences from the source

None - no binding source.

## Sources

- `.prd/do-not-expose-internal-error-details.md` (confirmed by tghcastro, 2026-11-29) - binding - scope, journey states, the reference
- Linear CAP-23 - binding - acceptance criteria and the handler location
- `docs/tech/definitions/logging.md`, `docs/tech/definitions/api.md` - binding - pino structured logs, what logs must not hold, Problem Details shape
