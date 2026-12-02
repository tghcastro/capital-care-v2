# Logging

- **Pino** — fast, structured JSON logging, the most common choice for modern Node APIs.
- Request-scoped context (e.g. `requestId`, current user id) is attached to every log line via Node's built-in `AsyncLocalStorage`, the standard Node substitute for Log4j-style MDC (Node has no threads, so there's no thread-local context — `AsyncLocalStorage` is the async-scoped equivalent).
- This context setup lives in the shared `middleware/` folder (see [architecture.md](./architecture.md#api-layering--composition)), same as the current-user resolver — cross-cutting, not owned by any single aggregate.
- Treat logs as potentially accessible outside the immediate request flow: do not log credentials, authentication tokens, full request bodies, or financial details by default. Minimize ordinary personally identifiable information (PII) in logs; any entity-specific logging need or exception must be specified in the relevant business rules.

## Audit Record

- `modules/identity` writes one JSON line per authentication event through the logger `apps/api` passes in (Pino): `{ "event": "auth.sign_in" | "auth.sign_out" | "auth.password_change", "outcome": "success" | "failure", "reason"?, "userId"?, "email"? }`.
- `reason` on failure: `unknown_email`, `wrong_password`, `user_deleted` (sign-in); `no_session` (sign-out); `wrong_current_password`, `invalid_new_password` (password change). `userId` appears only when the account exists.
- `email` is masked: the first and last character of the local part and the whole domain (`u***1@capital-care.test`; a local part of one or two characters keeps only its first character, `a***@x.io`).
- Never a password, an access token or a refresh token, in whole or in part.
