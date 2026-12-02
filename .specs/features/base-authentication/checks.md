# Base Authentication checks

Build: `pnpm type-check`; `pnpm lint`; `pnpm build`
Run node: `npx vitest run --project node --reporter=verbose`
Run web: `npx vitest run --project web --reporter=verbose`
Plan: `.specs/features/base-authentication/plan.md`

47 checks in 7 slices · 8 one-way doors · 0 open

The rule tests (`modules/identity/src/user/__test__/user.service.test.ts`) run `UserService` over in-memory doubles of the repositories, a fixed clock and a captured audit logger. The API tests (`apps/api/test/base-authentication.component.test.ts`) drive the real API (`createApp()`) on a disposable database, migrated by both modules, through the plan's examples. The config tests (`apps/api/test/identity-config.component.test.ts`) call `createApp()` with each bad value. The seed tests (`modules/identity/src/user/__test__/user.seed.test.ts`) run the seed on a disposable database and capture what it prints. The migration test (`apps/api/test/identity-migration.component.test.ts`, in `apps/api` because it composes both modules) runs the ledger's migrations 0000 to 0004 on a database, then the migration step's `migrateAll`. The boundary tests (`modules/identity/src/__test__/identity.boundaries.test.ts`) read the source trees. The tooling tests (`modules/identity/src/__test__/identity.tooling.test.ts`) read the Bruno collection, the CI workflow and the documents. The page tests (`apps/web/src/routes/__test__/auth.test.tsx`) perform each gesture with Testing Library against MSW and read what the page sent. Test titles carry `BA<n>`, the number of the check they prove.

Note on numbering: the plan was written when the ledger's last migration was `0002`; `0003` and `0004` have shipped since (CAP-12, CAP-24). The drop of the empty `user` table is therefore the ledger's next migration, `0005_*`, and AC 45 is proven from the ledger's latest migration (`0004`). The behaviour is the plan's; only the file number moves.

## Checks

### S1 - Sign in and reach one's own data

**C1** - `POST /auth/sign-in` with `  User1@Capital-Care.TEST ` and the right password answers `200` with `accessToken`, `expiresIn` 900, `user { id, email: "user1@capital-care.test", name }` and no password field, and a `cc_refresh` cookie with `HttpOnly`, `SameSite=Strict`, `Path=/auth`, `Max-Age=604800` (AC 1)
Proof: run node | ✓ Base authentication API > BA1 sign-in answers the token, the user and the refresh cookie

**C2** - A successful sign-in sets `last_login_at` to the clock's time (AC 2)
Proof: run node | ✓ Identity > BA2 a successful sign-in records the time of the sign-in

**C3** - Unknown email, wrong password and a `deleted` user each answer `401` with `detail` `Invalid email or password`, the three bodies byte-identical, no `Set-Cookie`, and no session row (AC 3)
Proof: run node | ✓ Base authentication API > BA3 every failed sign-in answers the same 401 with no cookie and no session
Proof: run node | ✓ Identity > BA3 a deleted user cannot sign in and gets no session

**C4** - A sign-in body with no email, a malformed email, or an empty password answers `400` with `type` `ValidationError` (AC 4)
Proof: run node | ✓ Base authentication API > BA4 an invalid sign-in body answers 400 ValidationError

**C5** - The refresh cookie carries `Secure` when `AUTH_COOKIE_SECURE` is unset and when it is `true`, and not when it is `false` (AC 5)
Proof: run node | ✓ Base authentication API > BA5 the refresh cookie is Secure unless AUTH_COOKIE_SECURE is false

**C6** - User 1 creates an account; user 2 lists accounts with its own token and does not see it; user 2 renaming user 1's account answers `404` (AC 6)
Proof: run node | ✓ Base authentication API > BA6 each user sees only their own data

**C7** - A data request with no token, a malformed token, a token signed with another secret, or a token expired one second ago answers `401` `UnauthorizedError` `Authentication required`, on `/categories`, `/accounts` and `/transactions`; `X-User-Id: alice` with no token answers `401` (AC 7)
Proof: run node | ✓ Base authentication API > BA7 a data request without a valid token answers 401

**C8** - No source file in `apps/api/src`, `modules/ledger/src`, `modules/identity/src` or `packages/shared/src` contains `x-user-id` (any case) (AC 8)
Proof: run node | ✓ Identity boundaries > BA8 no source reads X-User-Id

**C9** - `createApp()` throws naming `AUTH_JWT_SECRET` when it is missing or 31 characters long, and starts with 32 (AC 9)
Proof: run node | ✓ Identity config > BA9 AUTH_JWT_SECRET must be at least 32 characters

**C10** - `createApp()` throws naming the variable when `AUTH_ACCESS_TOKEN_TTL_SECONDS` or `AUTH_SESSION_IDLE_TTL_SECONDS` is `0`, `-1`, `1.5` or `abc`; unset they are 900 and 604800 (AC 10)
Proof: run node | ✓ Identity config > BA10 the lifetimes must be whole numbers of at least 1
Proof: run node | ✓ Identity config > BA10 the lifetimes default to 900 and 604800

**C11** - `POST /users` answers `404`, with and without a valid token (AC 11)
Proof: run node | ✓ Base authentication API > BA11 no route creates a user

**C12** - With `WEB_DIST_PATH` set, `GET /sign-in` and `GET /settings/password` answer `200 text/html` with the built `index.html` and `Cache-Control: no-cache`; `GET /nowhere` answers `404` (AC 12)
Proof: run node | ✓ API app: web static files > BA12 the client routes answer index.html and other paths 404

### S2 - Stay signed in, expire, sign out

**C13** - `POST /auth/refresh` with an active session's cookie answers `200` with a new access token and a new `cc_refresh` value, and moves the deadline to now + idle TTL; the previous cookie value used again answers `401` (AC 13)
Proof: run node | ✓ Base authentication API > BA13 refresh rotates the cookie and the old value stops working
Proof: run node | ✓ Identity > BA13 refresh moves the deadline to now plus the idle lifetime

**C14** - Refresh with no cookie, an unknown cookie, an expired session or a revoked session answers `401` and clears `cc_refresh` with `Max-Age=0`; idle TTL 60 s: refresh at 59 s → 200, next refresh 61 s after it → 401 (AC 14)
Proof: run node | ✓ Base authentication API > BA14 refresh without an active session answers 401 and clears the cookie
Proof: run node | ✓ Identity > BA14 the session expires after the idle lifetime without a refresh

**C15** - Sign-out with an active session's cookie marks the session revoked, clears the cookie and answers `204`; a later refresh with that cookie answers `401` (AC 15)
Proof: run node | ✓ Base authentication API > BA15 sign-out ends the session on the server

**C16** - Sign-out with no cookie, or an unknown one, clears the cookie and answers `204` (AC 16)
Proof: run node | ✓ Base authentication API > BA16 sign-out without a session still answers 204 and clears the cookie

**C17** - The same user signed in twice: both sessions refresh; after signing out of one, the other still refreshes (AC 17)
Proof: run node | ✓ Base authentication API > BA17 two devices refresh and sign out independently

### S3 - Change one's own password

**C18** - With sessions A and B, `POST /auth/password` from A with the right current password and a valid new one answers `204`; the old password then answers `401` at sign-in and the new one `200`; refresh with A → 200, with B → 401 (AC 18)
Proof: run node | ✓ Base authentication API > BA18 changing the password keeps this session and ends the others

**C19** - A wrong `currentPassword` answers `400` `Current password is incorrect` and the old password still signs in (AC 19)
Proof: run node | ✓ Base authentication API > BA19 a wrong current password changes nothing

**C20** - New password of 11 characters → 400 `Password must be 12 to 128 characters`; 12 → 204; 128 → 204; 129 → 400; equal to the current one → 400 `New password must be different from the current one` (AC 20)
Proof: run node | ✓ Identity > BA20 the new password must be 12 to 128 characters
Proof: run node | ✓ Identity > BA20 the new password must differ from the current one

**C21** - `POST /auth/password` with no token or an invalid token answers `401` (AC 21)
Proof: run node | ✓ Base authentication API > BA21 changing the password needs a valid token

**C22** - The stored `password_hash` starts with `$argon2id$` and never equals the password, after the seed and after a password change (AC 22)
Proof: run node | ✓ Base authentication API > BA22 passwords are stored only as Argon2id hashes

### S4 - Audit record

**C23** - A successful sign-in writes one line `event` `auth.sign_in`, `outcome` `success`, the full `userId`, `email` `u***1@capital-care.test`; masking gives `a***@x.io` for `ab@x.io` and `a@x.io` (AC 23)
Proof: run node | ✓ Identity > BA23 a successful sign-in writes one audit line with the masked email
Proof: run node | ✓ Identity > BA23 the email mask keeps the first and last character of the local part

**C24** - Failed sign-ins write one line with `outcome` `failure` and `reason` `unknown_email` (no `userId`), `wrong_password` and `user_deleted` (with `userId`), and the masked email (AC 24)
Proof: run node | ✓ Identity > BA24 a failed sign-in writes one audit line with its reason

**C25** - Sign-out success, sign-out with no session (`reason` `no_session`), password change success, `wrong_current_password` and `invalid_new_password` each write one line with `event`, `outcome`, `reason` on failure and `userId` and masked email when known (AC 25)
Proof: run node | ✓ Identity > BA25 sign-out and password change write one audit line each

**C26** - Sign-in, refresh, sign-out and password change through the API with known password, access token and refresh token values: none of them, nor its first 8 characters, appears in the captured log output (AC 26)
Proof: run node | ✓ Base authentication API > BA26 no password or token reaches the log

### S5 - Test users

**C27** - The seed on an empty database with `TEST_USER_PASSWORD_PREFIX` of 11 characters creates `user1@capital-care.test` to `user5@capital-care.test`, named `Test User 1` to `Test User 5`, `active`, each signing in with `<prefix><n>`, prints `created <email>` for each and returns exit code `0` (AC 27)
Proof: run node | ✓ Test user seed > BA27 the seed creates five test users

**C28** - The seed run again prints `skipped <email> (already exists)` five times, creates no duplicate, keeps each password hash unchanged and returns `0` (AC 28)
Proof: run node | ✓ Test user seed > BA28 running the seed again skips existing users

**C29** - The seed with the prefix unset, or of 10 characters, prints an error naming `TEST_USER_PASSWORD_PREFIX`, creates no user and returns `1` (AC 29)
Proof: run node | ✓ Test user seed > BA29 the seed refuses a missing or short prefix and creates nobody

### S6 - Web app

**C30** - While `/auth/refresh` has not answered, the app shows a loading state and no protected page content (AC 30)
Proof: run web | ✓ Auth pages > BA30 the app shows a loading state until the session is restored

**C31** - A signed-out user opening `/settings/password` sees `/sign-in`; after signing in, sees the change-password page (AC 31)
Proof: run web | ✓ Auth pages > BA31 a signed-out user is sent to sign-in and back to the page requested

**C32** - Opening `/sign-in` directly and signing in shows `/` (AC 32)
Proof: run web | ✓ Auth pages > BA32 signing in from the sign-in page shows the transactions page

**C33** - A signed-in user opening `/sign-in` sees `/` with no sign-in form (AC 33)
Proof: run web | ✓ Auth pages > BA33 a signed-in user opening sign-in sees the transactions page

**C34** - Submitting with an empty email, `not-an-email`, or an empty password shows `Enter your email`, `Enter a valid email`, `Enter your password` and sends no request (AC 34)
Proof: run web | ✓ Auth pages > BA34 the sign-in form checks its fields before sending

**C35** - A `401` from sign-in shows `Invalid email or password` and keeps the email typed (AC 35)
Proof: run web | ✓ Auth pages > BA35 a rejected sign-in shows the message and keeps the email

**C36** - A data request answering `401` triggers one `/auth/refresh` and a repeat with the new token; when refresh answers `401`, `/sign-in` shows `Session expired` and signing in returns to the page the user was on (AC 36)
Proof: run web | ✓ Auth pages > BA36 a 401 refreshes once and repeats the request
Proof: run web | ✓ Auth pages > BA36 an expired session shows sign-in with Session expired and returns after sign-in

**C37** - `Sign out` in the header calls `/auth/sign-out` and shows `/sign-in` with `Signed out`; the next data request carries no token (AC 37)
Proof: run web | ✓ Auth pages > BA37 sign out ends the session and shows Signed out

**C38** - `Change password` in the header shows `/settings/password` with `Current password`, `New password` and `Confirm new password` (AC 38)
Proof: run web | ✓ Auth pages > BA38 the header opens the change-password page

**C39** - Matching values → `Password changed` and the fields empty; a different confirmation → `Passwords do not match` and no request; an API `400` → its `detail` shown (AC 39)
Proof: run web | ✓ Auth pages > BA39 changing the password shows the outcome

**C40** - After sign-in, refresh and a data request, `localStorage`, `sessionStorage` and `document.cookie` hold nothing (AC 40)
Proof: run web | ✓ Auth pages > BA40 the access token lives only in memory

**C41** - Data requests send `Authorization: Bearer <token>` and no `X-User-Id`; a redirect target `//evil.example` or `https://evil.example` after sign-in shows `/` (AC 41)
Proof: run web | ✓ Auth pages > BA41 requests carry the bearer token and no X-User-Id
Proof: run web | ✓ Auth pages > BA41 a redirect target off this site shows the transactions page

### S7 - Tooling and documents follow

**C42** - The Bruno collection signs in first, sends `Authorization: Bearer {{accessToken}}` and no `X-User-Id` on every request, has missing-token requests in place of `Missing X-User-Id`, and requests for wrong credentials (401) and refresh with no cookie (401) (AC 42)
Proof: run node | ✓ Identity tooling > BA42 the Bruno collection signs in and sends the bearer token

**C43** - The CI smoke test and the API test container start the image with `AUTH_JWT_SECRET`, and the API test container seeds the test users before the Bruno run (AC 43)
Proof: run node | ✓ Identity tooling > BA43 the CI image runs start with AUTH_JWT_SECRET and seed the test users

**C44** - `security.md`, `web.md`, `logging.md`, `ci-cd.md`, `architecture.md`, `database.md`, `.env.example`, `tools/AGENTS.md` and `README.md` name `Authorization: Bearer`, `cc_refresh`, `AUTH_JWT_SECRET` and the other variables where each applies, and `X-User-Id` appears in none of them except as history (AC 44)
Proof: run node | ✓ Identity tooling > BA44 the documents describe the bearer token and not X-User-Id

**C45** - On a database migrated to the ledger's `0004` with an empty `user` table, the migration step applies the ledger's `0005` (drops `user`) and the identity migrations (creates `user` with the new columns and `user_session`) in one run; a second run changes nothing (AC 45)
Proof: run node | ✓ Identity migrations > BA45 one migration run moves the user table to the identity module
Proof: run node | ✓ Identity migrations > BA45 running the migrations again changes nothing

**C46** - No file in `modules/ledger/src` imports `@capital-care/identity`, and no file in `modules/identity/src` imports `@capital-care/ledger` (AC 46)
Proof: run node | ✓ Identity boundaries > BA46 the ledger and identity modules never import each other

**C47** - `pnpm build`, `pnpm type-check` and `pnpm test` exit 0 (AC 47)
Proof: `pnpm build && pnpm type-check && pnpm test`

## Coverage

| Set (size) | Member -> proof | Unproven |
| --- | --- | --- |
| `POST /auth/sign-in` statuses (3) | 200 C1 · 400 C4 · 401 C3 | - |
| `POST /auth/refresh` statuses (2) | 200 C13 · 401 C14 | - |
| `POST /auth/sign-out` statuses (1) | 204 C15, C16 | - |
| `POST /auth/password` statuses (3) | 204 C18 · 400 C19, C20 · 401 C21 | - |
| data routes `401` (3) | `/categories/*` C7 · `/accounts/*` C7 · `/transactions/*` C7, each table-driven over none, malformed, other secret, expired | - |
| `GET /sign-in`, `GET /settings/password` (2) | `/sign-in` C12 · `/settings/password` C12 | - |
| sign-in failure causes, AC 3 (3) | unknown email C3 · wrong password C3 · deleted C3 | - |
| one-way doors (8) | 1 `user` columns C1, C45 · 2 `user_session` C13, C45 · 3 Argon2id C22 · 4 access token C7, C9 · 5 audit log C23-C26 · 6 refresh cookie C1, C5 · 7 SPA fallback C12 · 8 identity module C45, C46 | - |
| stored entities (2) | `user` C2, C22, C45 · `user_session` C13, C15, C45 | - |
| config variables (5) | `AUTH_JWT_SECRET` C9 · `AUTH_ACCESS_TOKEN_TTL_SECONDS` C10 · `AUTH_SESSION_IDLE_TTL_SECONDS` C10, C14 · `AUTH_COOKIE_SECURE` C5 · `TEST_USER_PASSWORD_PREFIX` C27, C29 | - |
| password length, AC 20 (4 examples) | 11 C20 · 12 C20 · 128 C20 · 129 C20 | - |
| email mask, AC 23 (3 examples) | `user1@...` C23 · `ab@x.io` C23 · `a@x.io` C23 | - |
| audit events x outcomes (3 events) | `auth.sign_in` C23, C24 · `auth.sign_out` C25 · `auth.password_change` C25 | - |
| sign-in form messages, AC 34 (3) | `Enter your email` C34 · `Enter a valid email` C34 · `Enter your password` C34 | - |
| startup config: auth settings (3 assemblies) | `main.ts` via `createApp()` C9 · component test harness C10 · seed script C29 | - |
| documents, AC 44 (9) | `security.md` C44 · `web.md` C44 · `logging.md` C44 · `ci-cd.md` C44 · `architecture.md` C44 · `database.md` C44 · `.env.example` C44 · `tools/AGENTS.md` C44 · `README.md` C44 | - |

## Swept

- validation: C4, C20, C34
- failure modes: C29 (seed creates nobody on a bad prefix)
- idempotency: C28, C45 (second migration run), C16 (sign-out without a session)
- authorization: C6, C7, C11, C21
- concurrency: n/a - one refresh token per session row is rotated by an update matched on the old hash; two refreshes with the same cookie at once give one 200 and one 401, the same as C13's reuse case
- data lifecycle: C14 (expiry), C45 (table move, nothing to backfill: confirmed in plan)
- dependency failure: n/a - no external call; the database is local
- state transitions: C13, C14, C15, C17, C18 (Active → Active / Expired / Revoked)
- observability: C23, C24, C25, C26

## Handoff

- **Settled mid-build:** none
- **Dispatched:** Verifier at `2081568` (no screens sub-agent: no criterion cites a capture); that run ended before its report, so a new Verifier at `073033b`
- **Boundary:** C1-C47 built at `2e75818`
- **Abandoned:** none
- **Walked:** built app (`pnpm build`), `node dist/migrate.js` twice (second run applies nothing), `node dist/seed.js` twice (5 `created`, then 5 `skipped`), `node dist/main.js` with `WEB_DIST_PATH`: `GET /sign-in` 200 HTML; `GET /accounts` with no token 401 `Authentication required`; wrong password 401 `Invalid email or password`; sign-in 200 with `cc_refresh` (`Path=/auth; HttpOnly; SameSite=Strict; Max-Age=604800`); `POST /accounts` with the token 201 owned by the user's id; refresh 200; sign-out 204; refresh after sign-out 401; the log holds `auth.sign_in` failure/success and `auth.sign_out` lines with `u***1@capital-care.test`. No browser in this runner: the screens are proven by the page tests (C30-C41), and no capture binds them.
