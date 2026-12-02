# Base authentication verification

**Verdict**: FAIL
**Proofs**: `proofs.md` at 073033b
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `base-authentication.component.test.ts` `BA1 sign-in answers the token, the user and the refresh cookie` | yes for C1 as written - but `expiresIn` and `Max-Age` are asserted only at the defaults (900, 604800), so a hard-coded constant would pass; AC 1 fixes them to the configured values (see findings) |
| C2 | `user.service.test.ts` `BA2 a successful sign-in records the time of the sign-in` | yes - fixed clock, exact epoch ms |
| C3 | `base-authentication.component.test.ts` `BA3 every failed sign-in answers the same 401 with no cookie and no session`; `user.service.test.ts` `BA3 a deleted user cannot sign in and gets no session` | yes - three causes, byte-identical text, no Set-Cookie, zero session rows |
| C4 | `base-authentication.component.test.ts` `BA4 an invalid sign-in body answers 400 ValidationError` | yes - missing, malformed, empty password, blank email |
| C5 | `base-authentication.component.test.ts` `BA5 the refresh cookie is Secure unless AUTH_COOKIE_SECURE is false` | yes - unset / true / false as one exact map |
| C6 | `base-authentication.component.test.ts` `BA6 each user sees only their own data` | yes - user 2 lists `[]`, rename answers 404, owner id equals token user |
| C7 | `base-authentication.component.test.ts` `BA7 a data request without a valid token answers 401` | yes - 3 routes x 5 cases, exact body; valid token 200 as control |
| C8 | `identity.boundaries.test.ts` `BA8 no source reads X-User-Id` | yes - case-insensitive scan of the four trees, file-count floor |
| C9 | `identity-config.component.test.ts` `BA9 AUTH_JWT_SECRET must be at least 32 characters` | yes - missing, 31 throw naming the variable, 32 starts |
| C10 | `identity-config.component.test.ts` `BA10 the lifetimes must be whole numbers of at least 1`; `BA10 the lifetimes default to 900 and 604800` | yes - both variables, `0 -1 1.5 abc ''`, `1` accepted, defaults exact |
| C11 | `base-authentication.component.test.ts` `BA11 no route creates a user` | yes |
| C12 | `web-static.component.test.ts` `BA12 the client routes answer index.html and other paths 404` | yes - status, type, `no-cache`, exact body; `/nowhere`, `/settings`, `/sign-in/extra` 404 |
| C13 | `base-authentication.component.test.ts` `BA13 refresh rotates the cookie and the old value stops working`; `user.service.test.ts` `BA13 refresh moves the deadline to now plus the idle lifetime` | yes - new value differs, reuse 401, deadline exact after a 1200 s advance |
| C14 | `base-authentication.component.test.ts` `BA14 refresh without an active session answers 401 and clears the cookie`; `user.service.test.ts` `BA14 the session expires after the idle lifetime without a refresh` | yes - four causes, `Max-Age=0`; 59 s / +61 s example exact (sliding itself is held by C13's unit test) |
| C15 | `base-authentication.component.test.ts` `BA15 sign-out ends the session on the server` | yes - 204, cleared cookie, `revoked_at` set, later refresh 401 |
| C16 | `base-authentication.component.test.ts` `BA16 sign-out without a session still answers 204 and clears the cookie` | yes |
| C17 | `base-authentication.component.test.ts` `BA17 two devices refresh and sign out independently` | yes |
| C18 | `base-authentication.component.test.ts` `BA18 changing the password keeps this session and ends the others` | yes - old 401, new 200, A 200, B 401 |
| C19 | `base-authentication.component.test.ts` `BA19 a wrong current password changes nothing` | yes - exact detail, hash unchanged, old password still signs in |
| C20 | `user.service.test.ts` `BA20 the new password must be 12 to 128 characters`; `BA20 the new password must differ from the current one` | yes - 11/12/128/129 as one exact map with the detail and the stored hash per case |
| C21 | `base-authentication.component.test.ts` `BA21 changing the password needs a valid token` | yes - none, malformed, expired |
| C22 | `base-authentication.component.test.ts` `BA22 passwords are stored only as Argon2id hashes` | yes - after seed and after change |
| C23 | `user.service.test.ts` `BA23 a successful sign-in writes one audit line with the masked email`; `BA23 the email mask keeps the first and last character of the local part` | yes - exact record list; three plan examples plus `abc@x.io` |
| C24 | `user.service.test.ts` `BA24 a failed sign-in writes one audit line with its reason` | yes - exact records, `userId` absent for unknown email |
| C25 | `user.service.test.ts` `BA25 sign-out and password change write one audit line each` | yes - five exact records in order |
| C26 | `base-authentication.component.test.ts` `BA26 no password or token reaches the log` | yes - every secret and its first 8 characters absent; at least 4 lines captured so the log is not empty |
| C27 | `user.seed.test.ts` `BA27 the seed creates five test users` | yes - printed lines, rows, Argon2 verify per user and against the neighbour's password |
| C28 | `user.seed.test.ts` `BA28 running the seed again skips existing users` | yes - rows (with hashes) equal before and after a run with another prefix |
| C29 | `user.seed.test.ts` `BA29 the seed refuses a missing or short prefix and creates nobody` | yes - unset, empty, 10 characters; exit 1, one line naming the variable, no rows |
| C30 | `auth.test.tsx` `BA30 the app shows a loading state until the session is restored` | yes - refresh held open, no page, no form, no data request |
| C31 | `auth.test.tsx` `BA31 a signed-out user is sent to sign-in and back to the page requested` | yes - `/settings/password` only; `/` shares the same `RequireSession` wrapper in `appRoutes.tsx` |
| C32 | `auth.test.tsx` `BA32 signing in from the sign-in page shows the transactions page` | yes |
| C33 | `auth.test.tsx` `BA33 a signed-in user opening sign-in sees the transactions page` | yes |
| C34 | `auth.test.tsx` `BA34 the sign-in form checks its fields before sending` | yes - three messages, zero sign-in requests |
| C35 | `auth.test.tsx` `BA35 a rejected sign-in shows the message and keeps the email` | yes |
| C36 | `auth.test.tsx` `BA36 a 401 refreshes once and repeats the request`; `BA36 an expired session shows sign-in with Session expired and returns after sign-in` | yes - exact refresh count and the two Authorization values; the expiry case is driven by `POST /auth/password` through the same client path |
| C37 | `auth.test.tsx` `BA37 sign out ends the session and shows Signed out` | yes - next data request has no Authorization |
| C38 | `auth.test.tsx` `BA38 the header opens the change-password page` | yes |
| C39 | `auth.test.tsx` `BA39 changing the password shows the outcome` | yes - mismatch sends nothing, sent body exact, fields cleared, API detail shown |
| C40 | `auth.test.tsx` `BA40 the access token lives only in memory` | yes |
| C41 | `auth.test.tsx` `BA41 requests carry the bearer token and no X-User-Id`; `BA41 a redirect target off this site shows the transactions page` | yes |
| C42 | `identity.tooling.test.ts` `BA42 the Bruno collection signs in and sends the bearer token` | yes |
| C43 | `identity.tooling.test.ts` `BA43 the CI image runs start with AUTH_JWT_SECRET and seed the test users` | yes - every `docker run`, seed between start and Bruno |
| C44 | `identity.tooling.test.ts` `BA44 the documents describe the bearer token and not X-User-Id` | yes - nine files, terms per file, X-User-Id only on history lines |
| C45 | `identity-migration.component.test.ts` `BA45 one migration run moves the user table to the identity module`; `BA45 running the migrations again changes nothing` | yes - through `migrateAll`, the function `migrate.ts` hands to `runMigrateCommand`; columns, indexes, migration counts, untouched ledger rows, identical second snapshot |
| C46 | `identity.boundaries.test.ts` `BA46 the ledger and identity modules never import each other` | yes |
| C47 | lone proof `pnpm build && pnpm type-check && pnpm test` | yes - build and type-check pass; the only failing tests are `scripts/__test__/release.test.ts` (runner's `safe.bareRepository=explicit`), outside this feature |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| C1 holds `expiresIn` and the cookie `Max-Age` only at their defaults, so a hard-coded 900 / 604800 would pass; AC 1 fixes them to `AUTH_ACCESS_TOKEN_TTL_SECONDS` and `AUTH_SESSION_IDLE_TTL_SECONDS` | `base-authentication.component.test.ts:149` and `:156` assert the literals under default env; the unit harness also defaults to 900. A throwaway run at HEAD with 120 / 60 gave `expiresIn` 120, JWT `exp - iat` 120, `Max-Age=60`, so the code is right today | add a sign-in case with non-default lifetimes asserting `expiresIn`, `Max-Age` and the session deadline follow them | `030fe7a` - C1: BA1 signs in again with 120 / 60 and asserts `expiresIn` 120, JWT `exp - iat` 120 and `Max-Age=60` |
| An access token with no `exp` claim is accepted forever | own example at HEAD: an HS256 token signed with `AUTH_JWT_SECRET`, `iss` capital-care, no `exp` -> `GET /accounts` 200. `user.token.ts:36` calls `jwtVerify` without `requiredClaims`; the app never issues such a token, so this needs the secret, but door 4 makes `exp` part of every token | pass `requiredClaims: ['exp', 'sub']` to `jwtVerify` and add the no-`exp` case to BA7 | `030fe7a` - C7: `jwtVerify` requires `exp` and `sub`; BA7 case `no expiry` answers 401 |
| The seed measures `<prefix><n>` in UTF-16 units while the password rule counts characters (code points), so it can create a test user whose password breaks the 12-character rule | own example at HEAD: prefix of 6 emoji (`<prefix>1` = 7 characters, 13 UTF-16 units) -> exit 0, `created user1@capital-care.test`; `user.seed.ts:20` uses `.length`, `isValidPasswordLength` uses `[...password].length` | reuse `isValidPasswordLength` (or the same code-point count) in the seed's prefix check and add the case to BA29 | `030fe7a` - C29: the seed checks `<prefix><n>` with `isValidPasswordLength`; BA29 refuses a six-emoji prefix |
