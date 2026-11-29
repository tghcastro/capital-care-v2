# Do not expose internal error details verification

**Verdict**: FAIL
**Proofs**: `proofs.md` at f4897b5 (verified at 7d6343f; findings closed in f4897b5)
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `error-handling.component.test.ts` `EH1 the database closed while listing transactions answers 500 with the generic body and a UUID reference`, `EH1 a thrown KaboomError leaks no message, type name or stack frame` | yes - exact key set, every member value, UUID v4 regex; no `secret-internal-detail`, `KaboomError`, cause text or `at ` frame |
| C2 | `error-handling.component.test.ts` `EH2 the 500 writes one error record with the same reference, method, path and the error with its cause` | yes - exactly one error record, reference equal to the body's, `path` `/kaboom` for `/kaboom?x=1`, err type/message/frames and nested cause type/message/frames. It runs on the small app; EH3 shows `createApp()` passes its logger to the handler |
| C3 | `error-handling.component.test.ts` `EH3 two failures get two different references, each matching its record` | yes - two different UUIDs, records in order with matching reference and path |
| C4 | `error-handling.component.test.ts` `EH4 an unexpected error writes nothing through console` | yes - spies on error/warn/log/info/debug, none called, one error record |
| C5 | `error-handling.component.test.ts` `EH5 a failed insert logs its SQL text without the parameter values` | yes - exact message equal to the SQL without `params:`; the serialized record has no `12345`, `Salary` or `params:`, which also covers the stack. The error is built in the shape of a `DrizzleQueryError` and thrown from a route, not raised by the database |
| C6 | `error-handling.component.test.ts` `EH6 the record holds no request body, header or query value` | yes - real database failure through `createApp()`; serialized record has none of `hunter2`, `987.65`, `Rent`, `tok-abc`, `cookie-xyz`, `q-123`, `alice` (X-User-Id) |
| C7 | `error-handling.component.test.ts` `EH7 expected errors keep their status and body with no reference and no error record` | yes - 400/404/409/401 with the types the criterion names, no `reference`, zero error records. The 404 and 409 `detail` are not pinned, but the controllers that answer them are not in the diff |
| C8 | `error-handling.component.test.ts` `EH8 a DomainError reaching the final handler answers its status, class name and message` | yes - `toEqual` on the full body with a `DomainError` subclass (418, `TeapotError`), zero error records |
| C9 | `error-handling.component.test.ts` `EH9 malformed JSON '{"name":' answers 400 with no parser message`, `EH9 malformed JSON with a trailing comma answers 400 with no parser message` | yes - `toEqual` on the full body (so no `reference`), no parser text, zero records |
| C10 | `error-handling.component.test.ts` `EH10 a 101kb body answers 413 and a 99kb body does not` | yes - bodies are exactly 101*1024 and 99*1024 bytes; full 413 body; the 99kb body is below 500 with no `reference`; zero records |
| C11 | `error-handling.component.test.ts` `EH11 an unsupported charset answers 415 with a fixed client message` | yes - full body `toEqual`, no `klingon`, zero records |
| C12 | `api-error.test.ts` `EH12 a 500 with a reference throws its status, reference and the message with the reference` | yes - status, reference and the exact message |
| C13 | `api-error.test.ts` `EH13 an error without a reference keeps its detail`, `EH13 an error with no detail says Something went wrong` | yes - exact messages, reference undefined |
| C14 | `errorReference.test.tsx` `EH14 a failed load shows the generic message with the reference` | yes - `renderPage()` renders `TransactionsPage`; the alert text has the exact message with the reference |
| C15 | lone proof `grep -q 'res.body.detail: eq The request body is not valid JSON' '.../19 Create with malformed JSON.bru'` | partly - the file does what the criterion says (`POST {{baseUrl}}/categories`, body `{"name":`, asserts status `400` and the detail), and `ci-cd.yml` runs the whole collection with `bru run -r`. But the grep checks only the detail line (see Findings) |
| C16 | lone proof `grep -qx` over `post {`, `url: {{baseUrl}}/categories`, `Content-Type: application/json`, `{"name":` and `res.status: eq 400` in `.../19 Create with malformed JSON.bru` | yes - each line of the request is matched whole; appended by the builder for finding 1 |
| C17 | `error-handling.component.test.ts` `EH17 a failed query longer than 2000 characters logs its whole SQL text`, `EH17 the cause chain is logged five levels deep and a looping cause ends` | yes - the full SQL is matched from first to last column with no parameter value; the chain messages equal `level 0`..`level 5` exactly and a self-referencing cause stops at 6 nodes; appended by the builder for finding 2 |
| C18 | `error-handling.component.test.ts` `EH18 a thrown non-Error value answers the generic 500 and logs only its kind` | yes - generic 500 body, matching reference, `err` equal to the placeholder, no content of the value in the record; appended by the builder for finding 2 |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| C15's proof is looser than its criterion: it checks only the `detail` assertion line, so it still passes if the request changes method, URL or body, or drops `res.status: eq 400` | the proof is one `grep -q 'res.body.detail: eq ...'`; the criterion also fixes `POST /categories`, malformed JSON and `400` | make the proof also grep `res.status: eq 400`, `url: {{baseUrl}}/categories` under `post {`, and the malformed body line, or prove C15 with a `bru run` of that request | f4897b5 - C16 now matches the method, URL, content type, body and status lines |
| The diff adds error-record rules that no check names: messages are cut at 2000 characters (`MAX_MESSAGE_LENGTH`), the cause chain stops at depth 5 (`MAX_CAUSE_DEPTH`), and a non-Error thrown value is logged as `{ type: typeof, message: 'non-Error value thrown' }`. Cutting at 2000 characters drops the end of a long SQL text, which AC 5 says to keep | `apps/api/src/middleware/error-handler.ts:30-38,49-64`; no EH test throws a message over 2000 characters, a chain deeper than 5, or a non-Error value. A throwaway test at HEAD showed that a thrown string answers the generic 500 and is not logged | add checks for the cut length, the depth limit and the non-Error case, or state them in the plan (with how AC 5 treats a SQL text over 2000 characters) | f4897b5 - the 2000-character cut removed; C17 proves the whole SQL text and the depth limit, C18 the non-Error case |

Own examples at HEAD (throwaway tests, all passed, then deleted): AC 10 boundary, where a body of exactly 102400 bytes is not `413` and 102401 bytes is `413`; AC 9 with `not json`, `[` and `{"name": "x"`, which all answer `400` with the fixed detail and no record; AC 5 with `\r\nparams:` in the outer message and `\nparams:` in a nested cause, where both are dropped and both SQL texts are kept; AC 12 with a `503` that has a reference and its own detail, where the message shows the reference; AC 13 with an empty-string `reference` and `detail`, which give `Something went wrong` and no reference.
