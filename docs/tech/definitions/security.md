# Security

## Authentication

Built in-house in `modules/identity` (CAP-5); no external identity provider. History: until CAP-5 the acting user was whatever id the caller sent in an `X-User-Id` header, which anyone could forge; that header is gone and no code reads it.

- **Sign-in:** `POST /auth/sign-in` with `email` and `password`. Emails are stored trimmed and lower-case. Every failure (unknown email, wrong password, deleted user) answers the same `401` `Invalid email or password`, and an unknown email still runs one hash check, so the answer does not reveal which accounts exist.
- **Access token:** a JWT signed with `HS256` and `AUTH_JWT_SECRET` (at least 32 characters; the app refuses to start otherwise), claims `sub` (user id), `iss` `capital-care`, `iat`, `exp`. It lives `AUTH_ACCESS_TOKEN_TTL_SECONDS` (default 900). The client sends it as `Authorization: Bearer <token>` and keeps it in memory only, never in `localStorage`, `sessionStorage` or a script-readable cookie.
- **Refresh cookie:** `cc_refresh`, `HttpOnly; SameSite=Strict; Path=/auth; Max-Age=<AUTH_SESSION_IDLE_TTL_SECONDS>`, plus `Secure` unless `AUTH_COOKIE_SECURE=false` (only for local HTTP). It holds a random token; the server stores only its SHA-256 hash in `user_session`, one row per signed-in device. `POST /auth/refresh` rotates it and moves the session's idle deadline forward (sliding, default 7 days, `AUTH_SESSION_IDLE_TTL_SECONDS`); a reused or expired value answers `401` and clears the cookie.
- **Sign-out:** `POST /auth/sign-out` revokes the session on the server and clears the cookie (`204`, also with no session).
- **Change password:** `POST /auth/password` (bearer token, `currentPassword`, `newPassword`). Passwords are 12 to 128 characters and must differ from the current one. A change revokes every other session of the user; other devices keep access only until their access token expires (pure JWT, accepted trade-off).
- **Passwords:** stored only as Argon2id hashes (`@node-rs/argon2`, library defaults, PHC string in `password_hash`).
- **`requireUser` middleware:** the single place that resolves the acting user. It lives in the shared `middleware/` folder of `apps/api` (see [architecture.md](./architecture.md#api-layering--composition)), verifies the bearer token through the check `modules/identity` exports, and puts the user id in `res.locals.userId`. Services and routes depend on that resolved value and never read credentials themselves.
- **No acting user → `401`.** A data request (`/categories`, `/accounts`, `/transactions`) with no token, a malformed, forged or expired one answers `401` `UnauthorizedError` `Authentication required`. Exempt routes: `GET /health`, the `/auth` routes and the web app's static files and client routes.
- **No public user creation.** No route creates a user (`POST /users` answers `404`). Test users are created by the seed command (`pnpm db:seed`, `node dist/seed.js` in the image) with passwords `<TEST_USER_PASSWORD_PREFIX><n>`; user management is a later PRD.
- **Another user's data → `404`.** Services scope every lookup by the acting user, so another user's record answers `404`, the same as one that never existed.
- The web client sets the `Authorization` header only in the shared API client in `packages/shared` (see [web.md](./web.md#api-client)).
- Entities tied to a user (Account, Transaction, etc.) carry their owner's id in a `userId` text column with no foreign key to `user` (the ledger never imports the identity module).
- **Audit record:** sign-in, sign-out and password change each write one log line (see [logging.md](./logging.md#audit-record)).
- **Not yet:** rate limiting and lockout, password recovery, user management, MFA (each a later PRD).

## Security Headers

- `helmet()` as global middleware, using its defaults (disables `X-Powered-By`, sets `X-Content-Type-Options`, `Strict-Transport-Security`, etc.). Independent of the CORS/rate-limiting/auth status below — zero-config, applied from day one.

## CORS

- Not needed: web and API share one origin (see [web.md](./web.md#same-origin-serving)). Revisit only if they are ever served from different origins.

## Rate Limiting

- Not needed for now.
