# Architecture

## Language & Runtime

- **TypeScript** on **Node.js**
- Rationale: strong agent-workflow fit (compiler gives immediate, tool-visible feedback; dense training data for idiomatic generation); schema-as-code tooling (Drizzle, Zod) keeps DB/validation/types in sync.
- **Node version pinning:** select the current Node.js LTS release when initializing the workspace; pin its exact version in `.nvmrc` and constrain `engines.node` in `package.json` to that major version. Pin the exact pnpm version in the root `package.json` `packageManager` field so local development and CI use the same package manager.
- **ES modules:** use native Node.js ESM (`"type": "module"` in `package.json`) with TypeScript `module` and `moduleResolution` both set to `"NodeNext"`. Relative TypeScript imports include the emitted `.js` extension (for example, `import { helper } from './helper.js'`) to follow Node's ESM resolution rules. **Exception:** `apps/web` uses `"module": "ESNext"` with `"moduleResolution": "Bundler"` and no `.js` extensions in imports (see [web.md](./web.md#module-resolution)).
- **TypeScript strictness:** set `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes` to `true` in `tsconfig.json`. These checks catch null/undefined, unchecked indexed access, and ambiguity between omitted and explicitly `undefined` optional properties at compile time, giving generated code stronger compiler feedback before runtime.

## Repository Structure

Monorepo, single repository for API and Web:

```
capital-care/
  docs/                 # project documents (tech decisions)
  apps/
    api/                 # thin bootstrap only — wires express, mounts module routers
    web/                 # React SPA (see web.md)
  modules/
    ledger/               # the module: all Capital Care business logic lives here
  packages/
    shared/               # shared code you own: types, request/response Zod schemas, typed API client used by apps/web
  package.json            # workspace root
```

`modules/` holds **modules** — bounded, independent business domains (see API Layering & Composition below); this is distinct from `packages/`, which holds only cross-cutting code this project owns and maintains (e.g. `packages/shared`) and is not where third-party dependencies live. Third-party dependencies always install into `node_modules`, regardless of package manager, and should be excluded from agent/editor search (`.gitignore` + VS Code `files.exclude`/`search.exclude`) so they never consume agent context or tokens.

- **App boundary rule:** `apps/web` only ever talks to `apps/api` over HTTP — it never imports from `modules/ledger` or touches the DB directly, even though both apps live in the same monorepo (see [database.md](./database.md) for the matching DB-side statement of this rule).

## Package Manager / Workspace Tool

- **pnpm workspaces**
- Dependencies are still installed into each package's local `node_modules` (pnpm uses a global content-addressable store and symlinks to avoid duplicating files on disk), but this is independent of agent context cost — that's controlled by excluding `node_modules` from search/indexing, not by the choice of package manager.

## API Layering & Composition

- **Apps = bootstraps, modules = logic.** `apps/api` only wires Express and mounts routers; all business logic lives in `modules/<module>/`. There are two modules (see [ADR 002](../../adr/002-identity-as-a-separate-module.md)): `modules/ledger/` (aggregates `account/`, `category/`, `transaction/`) and `modules/identity/` (aggregate `user/`: users, sessions, sign-in, passwords; CAP-5). Each holds one folder per **aggregate** (business entity), with the same layout:
  ```
  modules/ledger/
    user/                       # aggregate — same shape repeats for account/, category/, transaction/
      user.entity.ts            # Drizzle table definition
      user.repository.ts        # DB access; maps row ↔ domain type (see below)
      user.service.ts           # business logic: validation, uniqueness checks, orchestration
      user.controller.ts        # req/res ↔ service calls + Express route binding (no separate route file)
      user.types.ts             # domain type
      user.dto.ts               # Zod schemas
      __test__/                 # unit specs for this aggregate
    shared/
      persistence/
        client.ts                # DB connection only — no repositories here
      errors.ts                  # shared custom error classes
    ledger.facade.ts             # pure delegation to services — no logic
    config.ts                    # module-level config (e.g. connection name, env lookups)
    index.ts                     # exports only the facade + the routers apps/api mounts
  ```
  ```
  apps/api/src/
    middleware/   # error handler, requireUser (bearer token → res.locals.userId), etc. — HTTP wiring, not module business logic
    app.ts        # composition root — wires express(), mounts modules/identity's /auth router and modules/ledger's routers behind requireUser
    migrate.ts    # migration step: the ledger's migrations, then the identity module's
    seed.ts       # creates the five test users (pnpm db:seed)
  ```
- Within an aggregate, the call chain still only calls the layer directly below it (controller → service → repository).
- **Boundary rule:** an aggregate may call another aggregate's `service` only, never its `repository` directly — keeps each aggregate's table(s)/queries encapsulated. Example: `transaction.service.ts` calls `accountService.getById(...)`, never `accountRepository`. See [database.md](./database.md#entity--table-naming-state-isolation) for the matching table-ownership/naming rule.
- **`index.ts` exports only the facade + routers (+ the types needed to use them).** `ledger.facade.ts` is for in-process/same-module callers; the routers are the pragmatic Express equivalent of what a NestJS module would auto-register from controller decorators. Domain types (e.g. `User`) are exported too, since callers need to know the shape of what the facade/router returns — repositories, services, and entities are never imported from outside `modules/ledger`.
- **Modules never import each other:** `modules/ledger` never imports `@capital-care/identity` and the reverse (ARCH-1 below). The ledger keeps only the owner's id in a `userId` column; `apps/api` composes both, handing the ledger the verified user id through `res.locals.userId`.
- **Scope of "modular":** adopted modules folder structure, aggregate-per-entity, facade + restricted `index.ts` exports, and co-located tests; deliberately not adopted: per-module DB connections, a DI container, or `<module>.module.ts` (that file exists in temp.md's NestJS source only to register providers with a DI container — Capital Care has none, so `index.ts` does that wiring directly instead) — multiple modules/subdomain splitting only make sense once there's more than one bounded context.
- **Composition/wiring: manual factory functions, no DI container.** Dependencies are passed explicitly (`createUserService(createUserRepository(db))`), wired once in `modules/ledger/index.ts`. Chosen specifically for AI-assisted development: everything is visible in plain TypeScript with no decorators/reflection/runtime container magic, so an agent (and the compiler) can trace and verify dependencies directly from the code — consistent with the low-ceremony rationale behind picking Express over NestJS (see [api.md](./api.md)).

## DB Types vs Domain Types

- **Row/schema types (Drizzle-inferred) never leak past the repository layer.** They may be similar to the application's domain/business types, but they are not the same type — a DB column is a storage detail, a domain type is a business concept.
- Repositories accept/return **domain types**; the mapping between a Drizzle row and a domain type happens inside the repository (or a dedicated mapper), not at the call site. This includes enum, money, and timestamp mapping.
- **Money specifically:** the repository maps the stored decimal-string column to a domain `Decimal` type (e.g. `decimal.js`). All arithmetic (sums, balances) happens in the app layer using that `Decimal` type — never native floating-point math. The storage rationale (why `TEXT`, not native `NUMERIC`) is documented in [database.md](./database.md).
- **Timestamps specifically:** the repository maps SQLite epoch-millisecond integers to domain `Date` values. API responses serialize those dates as ISO 8601 UTC strings, as specified in [database.md](./database.md#date--time).
- This keeps SQLite storage representations contained to the repository/entity layer — services, controllers, and validation (Zod) work with domain types rather than database-specific types.

## Environment Configuration

- All configuration (DB file path/connection string, JWT secret, etc.) comes from a `.env` file — never hardcoded. Commit a `.env.example` template; the actual `.env` stays gitignored.
- **Authentication settings** (read by `modules/identity` at startup; a bad value stops the app with a message naming the variable): `AUTH_JWT_SECRET` (required, at least 32 characters), `AUTH_ACCESS_TOKEN_TTL_SECONDS` (default 900), `AUTH_SESSION_IDLE_TTL_SECONDS` (default 604800), `AUTH_COOKIE_SECURE` (default `true`; `false` only for local HTTP). `TEST_USER_PASSWORD_PREFIX` is read only by the seed command. See [security.md](./security.md#authentication).
- **Web app location:** `WEB_DIST_PATH` is the directory of the built web app (`apps/web/dist`) that the API serves on its own port, on the same origin (see [web.md](./web.md#same-origin-serving)). It is optional: when unset, the API serves no static files. The Dockerfile sets it to `/app/public`; `.env.example` documents it.
- **Environment ports:** DEV host port `3000`, PRD host port `8000`. The container always listens on `3000` internally. The host port is set via `DEV_PORT`/`PRD_PORT` in `docker-compose.yml` (profiles `dev` and `prod`).

## Tooling

- **Linting & Formatting:** ESLint (flat config in `eslint.config.js`, `typescript-eslint` recommended + strict, TypeScript files only, no type-aware rules) + Prettier. `eslint-plugin-react-hooks` and `eslint-plugin-jsx-a11y` apply to `apps/web` only (see [web.md](./web.md#lint)). `pnpm lint` runs in CI.

### Architecture lint rules

`pnpm lint` also enforces the architecture decisions below with `no-restricted-imports` blocks in `eslint.config.js`. Each decision has a rule ID that appears in the error message. The `MODULES` list in that file names every module; add a module there when you create it.

| Rule   | Decision                                                                       | What fails                                                                                                                                                        |
| ------ | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ARCH-1 | AD-008, AD-011 (see [ADR 002](../../adr/002-identity-as-a-separate-module.md)) | A file in `modules/<a>` imports `modules/<b>` (package name or relative path). Modules cooperate through a callback wired in `apps/api`.                          |
| ARCH-2 | AD-006 (see [ADR 001](../../adr/001-keep-business-rules-in-the-api.md))        | A file in `apps/web` imports any module. Business rules stay in the API; the web app only calls it over HTTP.                                                     |
| ARCH-3 | AD-008, AD-011                                                                 | Code in `apps/` or `packages/` imports a module's internals (`@capital-care/<module>/...` or a relative path into `modules/<module>/`) instead of its `index.ts`. |

Not covered by lint: AD-014 (modules log through their own logger interface), which no import pattern can express.
