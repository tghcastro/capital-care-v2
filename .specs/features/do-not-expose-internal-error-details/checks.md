# Do not expose internal error details checks

Build: `pnpm type-check`; `pnpm lint`; `pnpm build`
Run node: `pnpm exec vitest run --project node apps/api/test/error-handling.component.test.ts --reporter=verbose 2>&1`
Run web: `pnpm exec vitest run --project web src/lib/__test__/api-error.test.ts src/routes/__test__/errorReference.test.tsx --reporter=verbose 2>&1`
Plan: `.specs/features/do-not-expose-internal-error-details/plan.md`

15 checks in 5 slices · 0 one-way doors · 0 open

The API tests run the whole app from `createApp()` on a disposable database, with a fake logger that
keeps every record. A real unexpected failure comes from the database: the connection is closed, or
the `transactions` table is dropped behind the app's back so the insert fails as a `DrizzleQueryError`
carrying its parameters. Errors no route throws today (a custom error class with a cause, a
`DomainError` reaching the final handler) are thrown from a route on a small app that mounts the same
`errorHandler`. Test titles carry `EH<n>`, the number of the check they prove.

## Checks

### S1 - An unexpected failure answers generically and is logged with a reference

**C1** - An unexpected error answers `500` `{ type: "about:blank", title: "Internal Server Error", status: 500, detail: "Something went wrong", instance, reference: <UUID> }`, with no internal message, error type or stack frame (AC 1)
Proof: run node | ✓ API error handling > EH1 the database closed while listing transactions answers 500 with the generic body and a UUID reference
Proof: run node | ✓ API error handling > EH1 a thrown KaboomError leaks no message, type name or stack frame

**C2** - The `500` writes exactly one `error` record with the same `reference`, the `method`, the `path` without query, and `err` with `type`, `message`, `stack` and `cause` (AC 2)
Proof: run node | ✓ API error handling > EH2 the 500 writes one error record with the same reference, method, path and the error with its cause

**C3** - Two unexpected failures get two different references, each matching its own record (AC 3)
Proof: run node | ✓ API error handling > EH3 two failures get two different references, each matching its record

**C4** - No `console` method is called for an unexpected error (AC 4)
Proof: run node | ✓ API error handling > EH4 an unexpected error writes nothing through console

**C5** - A failed query's parameter values are dropped from the logged message and stack; its SQL text stays (AC 5)
Proof: run node | ✓ API error handling > EH5 a failed insert logs its SQL text without the parameter values

**C6** - The error record holds no request body, `Authorization`, `Cookie` or `X-User-Id` header value, and no query string value (AC 6)
Proof: run node | ✓ API error handling > EH6 the record holds no request body, header or query value

### S2 - Expected errors keep their answer

**C7** - Validation `400`, not found `404`, conflict `409` and missing user `401` answer as before, with no `reference` and no error record (AC 7)
Proof: run node | ✓ API error handling > EH7 expected errors keep their status and body with no reference and no error record

**C8** - A ledger `DomainError` reaching the final handler answers its `statusCode`, `title` its class name and `detail` its message, with no `reference` and no error record (AC 8)
Proof: run node | ✓ API error handling > EH8 a DomainError reaching the final handler answers its status, class name and message

### S3 - Client mistakes get a clear client error

**C9** - Malformed JSON answers `400` `title: "Bad Request"`, `detail: "The request body is not valid JSON"`, with no parser message, no `SyntaxError`, no `reference` and no error record (AC 9)
Proof: run node | ✓ API error handling > EH9 malformed JSON '{"name":' answers 400 with no parser message
Proof: run node | ✓ API error handling > EH9 malformed JSON with a trailing comma answers 400 with no parser message

**C10** - A body over 100kb answers `413` `title: "Payload Too Large"`, `detail: "The request body is too large"`, no `reference`, no error record; a 99kb body is not `413` (AC 10)
Proof: run node | ✓ API error handling > EH10 a 101kb body answers 413 and a 99kb body does not

**C11** - Another body-parser 4xx (unsupported charset) answers its status (`415`) with `detail: "The request could not be read"`, no parser message, no `reference`, no error record (AC 11)
Proof: run node | ✓ API error handling > EH11 an unsupported charset answers 415 with a fixed client message

### S4 - The web app shows the reference

**C12** - An error answer with a `reference` makes the client throw `ApiError` with that `status`, that `reference` and message `Something went wrong (reference: <reference>)` (AC 12)
Proof: run web | ✓ ApiError > EH12 a 500 with a reference throws its status, reference and the message with the reference

**C13** - An error answer without a `reference` keeps today's message: the `detail`, or `Something went wrong` when there is none (AC 13)
Proof: run web | ✓ ApiError > EH13 an error without a reference keeps its detail
Proof: run web | ✓ ApiError > EH13 an error with no detail says Something went wrong

**C14** - When loading the transactions page fails with `500` and a reference, its alert shows `Something went wrong (reference: <reference>)` (AC 14)
Proof: run web | ✓ Transactions page error reference > EH14 a failed load shows the generic message with the reference

### S5 - The API collection covers the malformed body

**C15** - The Bruno collection sends malformed JSON to `POST /categories` and asserts `400` with `detail` `The request body is not valid JSON` (AC 15); CI's `build` job runs it against the image
Proof: `grep -q 'res.body.detail: eq The request body is not valid JSON' 'tools/bruno/capital-care/Categories/Errors/19 Create with malformed JSON.bru'`

## Coverage

| Set (size) | Member -> proof | Unproven |
| --- | --- | --- |
| error classes reaching the final handler (4) | unexpected (DB closed, `KaboomError`, `DrizzleQueryError`) C1 C2 C5 · `DomainError` C8 · body-parser parse/too large C9 C10 · other body-parser 4xx C11 | - |
| any route, unexpected failure statuses (1) | 500 C1 | - |
| any route with a JSON body statuses (2) | 400 C9 · 413 C10 | - |
| 500 body members (6) | `type` C1 · `title` C1 · `status` C1 · `detail` C1 · `instance` C1 · `reference` C1 | - |
| error record fields (4) | `reference` C2 · `method` C2 · `path` C2 · `err` (type, message, stack, cause) C2 | - |
| AC 1 examples (2) | DB closed C1 · `KaboomError` C1 | - |
| AC 6 secrets kept out (4) | body `password`/`amount` C6 · `Authorization` C6 · `Cookie`/`X-User-Id` C6 · query value C6 | - |
| AC 7 expected errors (4) | 400 C7 · 404 C7 · 409 C7 · 401 C7 | - |
| AC 9 examples (2) | `{"name":` C9 · trailing comma C9 | - |
| AC 10 examples (2) | 101kb C10 · 99kb C10 | - |
| web client message (3) | with reference C12 · detail C13 · none C13 | - |
| startup config: app logger with `error` (1 shared assembly) | `createApp()`, used by `main.ts` and the tests C2 | - |

## Swept

- validation: C9, C10, C11
- failure modes: C1, C2
- idempotency: n/a - no write is retried or deduplicated by this change
- authorization: existing - each controller's `X-User-Id` check, kept by C7
- concurrency: C3 (each failure its own reference, generated per request with no shared state)
- data lifecycle: n/a - nothing is stored
- dependency failure: C1, C5 (the database fails)
- state transitions: n/a - no state machine
- observability: C2, C4, C5, C6

## Handoff

- **Settled mid-build:** none
- **Dispatched:** none
- **Boundary:** none yet
- **Abandoned:** none
