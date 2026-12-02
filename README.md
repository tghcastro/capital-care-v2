# Capital Care

[![CI/CD](https://github.com/tghcastro/capital-care-v2/actions/workflows/ci-cd.yml/badge.svg?branch=main)](https://github.com/tghcastro/capital-care-v2/actions/workflows/ci-cd.yml)
[![CodeQL](https://github.com/tghcastro/capital-care-v2/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/tghcastro/capital-care-v2/actions/workflows/codeql.yml)

A lightweight personal finance tracker for recording expenses (transactions), each classified by a category and paid from an account.

![Capital Care transactions page: a month of transactions with running balances, and the monthly summary with the final available balance](docs/images/transactions-summary.png)

Example transaction:

| Date | Description | Amount | Category | Account |
|------|-------------|--------|----------|---------|
| 29/Oct/2026 | Best Market - Some groceries | 20.00 | Groceries | Credit Card |

## About This Project

This is a learning project: the real goal is practicing agentic development workflows, with the finance tracker itself as the vehicle.

### How it is built

One developer and AI agents (Claude Code), working through a spec-driven flow where the human makes every product decision and the agents plan, build and verify:

```mermaid
flowchart LR
    A[Linear issue] --> B[PRD] --> C[Plan + checks<br/>reviewed by owner] --> D[Build] --> E[PR + CI] --> F[Release]
    D -.-> G[Independent verification] -.-> E
```

- **Linear** tracks the work, **Claude Code** plans and builds it, **GitHub Actions** tests and ships it, **Slack** gets the updates.
- Every feature has a PRD ([`.prd/`](.prd/)), a reviewed plan with proof-backed checks ([`.specs/features/`](.specs/features/)), and a decision log ([`.specs/STATE.md`](.specs/STATE.md)).
- Agents get context through [`AGENTS.md`](AGENTS.md) files and reusable [skills](.claude/skills/).
- Black-box acceptance tests live in a separate repository, [capital-care-tests](https://github.com/tghcastro/capital-care-tests): one folder per test tool and language (Playwright with TypeScript first), all run against the published image. See [docs/workflow.md](docs/workflow.md#acceptance-tests).

The full process, with one feature followed end to end, is in **[docs/workflow.md](docs/workflow.md)**.

---

## Getting Started

### Prerequisites

- **Node.js**: 24.x (LTS) — check with `node --version`
- **pnpm**: 12.21.0+ — install with `npm install -g pnpm`

### Setup

1. **Install dependencies** (one time, from the repo root):
   ```bash
   pnpm install
   ```

2. **Build the project**:
   ```bash
   npm run build
   ```
   
   This compiles TypeScript in all packages. Output goes to `dist/` directories.

---

## Running the API

### Start the server

```bash
npm run dev
```

The API starts on `http://localhost:3000`. It refuses to start without `AUTH_JWT_SECRET`
(at least 32 characters): copy `.env.example` to `.env` and set it (see
[Signing in](#signing-in)).

Health check: `curl http://localhost:3000/health`

### Signing in

Every data route needs a session (CAP-5). There is no public sign-up: create the five test
users `user1@capital-care.test` to `user5@capital-care.test` (passwords
`<TEST_USER_PASSWORD_PREFIX><n>`, at least 12 characters) on a migrated database:

```bash
TEST_USER_PASSWORD_PREFIX=choose-a-prefix- pnpm db:seed   # or, in a container: node dist/seed.js
```

Running it again skips existing users and keeps their passwords. Then sign in at `/sign-in` in
the web UI, or call `POST /auth/sign-in`: it answers an access token, sent as
`Authorization: Bearer <token>` on every data request, and sets the `cc_refresh` cookie used by
`POST /auth/refresh`. Settings: `AUTH_JWT_SECRET`, `AUTH_ACCESS_TOKEN_TTL_SECONDS` (default 900),
`AUTH_SESSION_IDLE_TTL_SECONDS` (default 604800), `AUTH_COOKIE_SECURE` (default `true`; set it
to `false` for local HTTP, or the browser will not send the cookie). Details:
[security.md](docs/tech/definitions/security.md#authentication).

---

## Running with Docker

The app (API + web UI, one image, one origin) runs in a container defined in a single
`docker-compose.yml`, with one Compose profile per environment. Both run pending
migrations before the server starts, and both serve the web UI at the root URL. Both need
`AUTH_JWT_SECRET` in `.env`, and test users created with `node dist/seed.js` inside the
container (see [Signing in](#signing-in)).

| Profile | Service | Host port | Database | Command |
|---------|---------|-----------|----------|---------|
| `dev` (local work, builds the image from source) | `capital-care-dev` | `3000` | In memory (`tmpfs`). Discarded when the container stops or restarts — every run starts clean. | `docker compose --profile dev up --build` |
| `prod` (pulls the release set in `PRD_IMAGE_TAG`) | `capital-care-prd` | `8000` | Named volume `capital-care-data`. Survives restarts. | `docker compose --profile prod up -d` |

- The container always listens on port 3000 internally; only the published host port
  differs. Override it with `DEV_PORT` (dev) or `PRD_PORT` (prod) if needed.
- **DEV**: web UI and API at `http://localhost:3000`. Health check: `curl http://localhost:3000/health`
- **PRD**: web UI and API at `http://localhost:8000`. Health check: `curl http://localhost:8000/health`
- Stop DEV with `docker compose --profile dev down`. No data is kept.
- Stop PRD with `docker compose --profile prod down` (data is kept). Delete PRD data with
  `docker compose --profile prod down -v`. This is irreversible.
- **PRD** runs a release, never `latest`: set `PRD_IMAGE_TAG` (for example `0.3.0`) in `.env`.
  To deploy a new release, change it and run `docker compose --profile prod up -d`. Before
  applying a new migration, the container backs up the database (see below).
- Back up and restore PRD data with `dist/backup.js` and `scripts/db-restore.sh`: see
  [Backup and restore](docs/operations/backup-and-restore.md).

### Published images

Every push to `main` and every release tag is published to GitHub Container Registry. Pull and run a published image without building it locally:

```bash
docker pull ghcr.io/tghcastro/capital-care-v2:latest   # most recent build of main
docker pull ghcr.io/tghcastro/capital-care-v2:0.1.0    # a release (see below)

docker run -p 3000:3000 -e AUTH_JWT_SECRET=<at-least-32-characters> ghcr.io/tghcastro/capital-care-v2:latest
curl http://localhost:3000/health
```

- The database lives in `/app/data` inside the container. Mount a volume there to keep data after the container is removed, for example `-v capital-care-data:/app/data`.
- Pipeline details, tags and the release rules are in [ci-cd.md](docs/tech/definitions/ci-cd.md).

### Releasing

Releases are batched: one is cut when the owner asks. A release is a version tag on a commit that is already on `main`. The release script checks out the latest `main`, picks the version from the commits since the last release (`feat` → minor, `fix` → patch), prints the release notes, tags and pushes:

```bash
scripts/release.sh --dry-run
```

```bash
scripts/release.sh
```

It refuses uncommitted changes, an existing tag, a release with no `feat` or `fix`, and a breaking change (major version). For those, pass the version yourself, for example `scripts/release.sh 0.3.0`.

The pipeline publishes `0.3.0`, `0.3` and `sha-<short-sha>` (it does not move `latest`), smoke-checks the published image and creates the GitHub Release with notes that list the closed `CAP-n` issues. A tag whose commit is not on `main` fails before anything is published. The full policy, including when an agent may release on its own, is in [ci-cd.md](docs/tech/definitions/ci-cd.md#releases).

### Database migrations

```bash
pnpm build          # compiles TypeScript and copies SQL migrations into dist/
pnpm db:migrate     # applies pending migrations to DB_PATH (default ./data/capital-care.db)
pnpm db:generate    # after changing a ledger schema: generates a new SQL migration
pnpm db:seed        # creates the five test users (needs TEST_USER_PASSWORD_PREFIX)
```

Each module has its own migrations: `modules/ledger` and `modules/identity` (users and
sessions, with its own migrations table). `db:migrate` applies the ledger's first, then the
identity module's. Generate an identity migration with
`pnpm --filter @capital-care/identity db:generate`.

When migrations are pending on an existing database, `db:migrate` first backs it up into
`BACKUP_DIR` (default `./backups`) and applies nothing if that fails. Create the folder
(`mkdir -p backups`) before migrating a local database you want to keep.

---

## Testing Manually

### API Collection (Bruno)

The API requests live in a [Bruno](https://www.usebruno.com) collection (open-source API client, plain-text `.bru` files) at [tools/bruno/capital-care](tools/bruno/capital-care).

- **Open it:** in Bruno, choose *Open Collection* and select `tools/bruno/capital-care`.
- **Pick an environment** (top-right in Bruno):
  - `DEV`: `baseUrl` `http://localhost:3000`
  - `PRD`: `baseUrl` `http://localhost:8000`
  - `CI`: `baseUrl` `http://127.0.0.1:3000`, used by the CI `build` job against the built image on an empty database.
  - Before the first request, the collection signs in as `user1@capital-care.test` and `user2@capital-care.test` (passwords from `TEST_USER_PASSWORD_PREFIX` in your shell, so seed the users first) and sends `Authorization: Bearer {{accessToken}}` on every request. Requests that check one user cannot read another user's data send the second user's token, `{{otherAccessToken}}`. (History: before CAP-5 the collection sent an `X-User-Id` header.)
- **Run from the CLI** (optional): `npm i -g @usebruno/cli`, then `cd tools/bruno/capital-care && TEST_USER_PASSWORD_PREFIX=<prefix> bru run --env DEV -r`. Start the API first (see [Running the API](#running-the-api) or [Running with Docker](#running-with-docker)).
- **Accounts folder:** `Accounts/` mirrors `Categories/`. Its last error request fills the second test user's accounts up to the account limit (`ACCOUNT_LIMIT`: 5 in DEV, 99 in PRD) and checks that the next create is refused, then deletes everything it created.
- **Auth folder:** wrong credentials (`401`), refresh with no session cookie (`401`) and a sign-in.
- **Transactions folder:** `Transactions/` creates its own category and account, then walks a monthly, a one-off and an instalment transaction through create, month view, edit, settle, undo settlement and stop, and removes everything it created. Its `Errors/` folder covers the 4xx responses (invalid fields, unknown category, another user's transaction, settling twice).
- **Add requests:** create a `.bru` file in the matching folder (or use *New Request* in Bruno), then commit it with the code. Keep names unique per run (for example with `{{$timestamp}}`), and delete any data the request creates, because PRD data persists.

### API Usage Example

The full API reference — every endpoint, request/response shapes, and error cases — lives
in the Bruno collection above ([tools/bruno/capital-care](tools/bruno/capital-care)). Here
is one example, creating a category, to get started:

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/auth/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email": "user1@capital-care.test", "password": "<prefix>1"}' | jq -r .accessToken)

curl -X POST http://localhost:3000/categories \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"name": "Groceries", "description": "Food and household items"}'
```

**Expected response** (201 Created):
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "userId": "7f0c2a1e-5b7d-4c8e-9a51-3d2b6f4e8c10",
  "name": "Groceries",
  "description": "Food and household items",
  "createdAt": "2026-11-06T13:45:30.123Z",
  "updatedAt": "2026-11-06T13:45:30.123Z"
}
```

---

## Running Tests

### Unit tests (if pnpm cache is healthy)

```bash
npm test
```

Tests are located in `modules/ledger/src/category/__test__/` and cover:
- Create (7 tests)
- Uniqueness (1 test)
- List & sort (3 tests)
- Update (4 tests)
- Delete (2 tests)

### Build & type check

```bash
npm run build        # TypeScript compilation
npm run type-check   # Type checking only (no emit)
npm run lint         # ESLint (if setup complete)
```

---

## Project Structure

```
capital-care/
  apps/api/                    # Express API app
    src/app.ts                 # Composition root, mounts routers behind requireUser
  modules/identity/            # Users, sessions, sign-in, passwords (own migrations)
  modules/ledger/              # Category, transaction, account logic
    src/
      category/                # Category aggregate (C R U D)
        category.controller.ts # HTTP handlers
        category.service.ts    # Business logic
        category.repository.ts # DB access
        category.entity.ts     # Drizzle table
        __test__/              # Unit tests
      shared/                  # DB client, error types
  packages/shared/             # Shared types, Zod schemas (future)
  tools/bruno/capital-care/    # Bruno API collection (DEV/PRD environments)
  docs/tech/definitions/       # Architecture decisions (read for context)
```

---

## Contributing / AI Agent Context

If you're an AI agent working in this repo, start at [AGENTS.md](AGENTS.md) instead of this file.
