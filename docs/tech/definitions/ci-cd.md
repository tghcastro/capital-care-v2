# CI/CD

## Pipeline

Defined in [.github/workflows/ci-cd.yml](../../../.github/workflows/ci-cd.yml). Five jobs run in order:

```
test ──► security ──► build ──► publish ──► release
```

- **test:** install with the frozen lockfile, then type-check, build, and run all tests with coverage (`pnpm test:coverage`: the `node` Vitest project for the ledger module and the API app, and the `web` project for `apps/web`). The step fails when a coverage threshold is not met (see [testing.md](./testing.md#coverage)). The HTML, JSON and text reports are uploaded as the `coverage-report` artifact (14-day retention, also when the run fails). Type-check, lint and build also cover `apps/web`. `pnpm type-check` runs the `type-check` script of every workspace package, so it checks the source and tests of each one without a prior build. `modules/ledger` and `apps/api` use a `tsconfig.typecheck.json` that adds the tests the build config leaves out (`__test__/`, `apps/api/test/`); the `apps/api` one also resolves the workspace packages from source instead of through project references.
- **security:** a production dependency audit that fails only on `critical` advisories. A second audit lists all advisories in the log and does not fail the run. On pull requests, dependency review also runs.
- **build:** build the `runtime` stage of the [Dockerfile](../../../Dockerfile). Load the image, start it with `AUTH_JWT_SECRET` (the app refuses to start without one; the workflow sets a non-secret CI-only value in `CI_AUTH_JWT_SECRET`), and check that `GET /health` returns `{"status":"ok"}` within 30 seconds, then that `GET /` returns `200` with `text/html` (the web app is served from the same image). Then start the same image again in a new container with no volume, so the database is empty on every run (also with `AUTH_JWT_SECRET`), create the five test users in it with the seed command (`docker exec ... node dist/seed.js`, with `TEST_USER_PASSWORD_PREFIX` from the workflow env), and run the whole [Bruno collection](../../../tools/bruno/capital-care) against it with the Bruno CLI (`@usebruno/cli`, pinned to an exact version) and the `CI` environment; the collection signs in as two test users and sends `Authorization: Bearer <token>` on every request. A failing request fails the job, so nothing is published. The JUnit, JSON and HTML reports are uploaded as the `bruno-results` artifact (14-day retention, also when the run fails). The image is passed to the next job as an artifact (one-day retention, pushes only).
- **publish:** runs only on pushes to `main` and version tags, never on pull requests. It pushes the same image that was built and smoke-tested, not a rebuild.
- **release:** runs only on version tags, after publish. It logs in to GHCR, pulls the version tag back from the registry and runs the same smoke check as build (started with `AUTH_JWT_SECRET`, `/health` within 30 seconds, then `GET /` with `text/html`) on the image as published. Then it writes the notes with [scripts/release_notes.py](../../../scripts/release_notes.py) and creates the GitHub Release for the tag (`gh release create --verify-tag`). A failed smoke check creates no GitHub Release. See [Releases](#releases).

## Spec Gates

Defined in [.github/workflows/spec-gates.yml](../../../.github/workflows/spec-gates.yml). One job, `spec-gates`, runs on every pull request to `main`, also when the PR title or description is edited. It checks out the PR head commit (not the merge commit) with full history, installs the dependencies with the frozen lockfile (the proofs are the project's own build and test commands), sets `PYTHONDONTWRITEBYTECODE` so no `.pyc` file dirties the tree that `check_proofs.py` requires clean, runs the unit tests of the gate script, then runs [scripts/spec_gates.py](../../../scripts/spec_gates.py). The job fails when any of these fails:

- **Feature folders:** for every folder under `.specs/features/` that the PR changes, the job runs the tlc-spec-lean `check_proofs.py` at the PR head (every proof in `checks.md` must pass; `proofs.md` is never committed, so the job writes it), then `validate_verification.py` (a `verification.md` with every check judged and every finding closed). A folder the PR deletes is skipped, and so is a folder with no `checks.md` yet (a plan merged for review on its own); such a folder does not count as the feature folder of a code PR.
- **Commits:** every non-merge commit in the PR must pass `check_commit.py` (Conventional Commits) and carry a `Refs: CAP-<n>` footer ([git.md](./git.md#commit-messages)).
- **PR title:** must pass `check_commit.py`, because it becomes the squash commit on `main`.
- **Code without a feature:** a PR that changes code (any path outside `docs/`, `.specs/`, `.prd/`, `.prompts/` that is not a `*.md` file) and no gated feature folder fails unless its title type is `docs` or `chore`.

Pull requests opened by `dependabot[bot]` skip the commit and title checks, because Dependabot writes `chore(deps): Bump ...`. Their type is `chore`, so the code check passes.

**Exempt folders:** [.github/spec-gates-exempt.txt](../../../.github/spec-gates-exempt.txt) lists the feature folders that predate the job and do not pass yet. The job reads the list at the PR's base commit, so a PR can remove an entry but cannot exempt its own folder. The job skips them, and they do not count as the feature folder of a code PR. Remove a folder from the list once it passes.

**Blocking merges:** the job blocks a merge only when `spec-gates` is a required status check in the branch protection rule (or ruleset) for `main`. That is a repository setting, not a file in this repository.

## Code Review

Defined in [.github/workflows/code-review.yml](../../../.github/workflows/code-review.yml). One job, `code-review`, runs on every pull request to `main` (opened, synchronize, reopened, ready_for_review, labeled, unlabeled). It runs the [`pr-review`](../../../.claude/skills/pr-review/SKILL.md) skill with `anthropics/claude-code-action` (model `sonnet`, at most 30 turns, tools limited to reading the repository, `gh pr diff/view`, read-only git and inline comments). The skill returns its findings as JSON (`--json-schema`); [scripts/code_review_report.py](../../../scripts/code_review_report.py) writes the one summary comment from it and decides the result. How the owner uses it: [operations/code-review.md](../../operations/code-review.md). Decision: [ADR-006](../../adr/006-human-approval-and-review-gates.md).

- **Fails** when a blocking finding is open, unless the PR has the `review-override` label, added by an approver. A new push removes that label.
- **Fails closed:** a review that crashes, times out or returns no result waits for a human, the same as a disabled review. The summary comment then shows the reviewer's reason, read from the action's execution file (`claude-execution-output.json`), shortened to one line with token-like strings redacted.
- **Re-reviews:** when the last reviewed commit is still in the branch, the next run re-checks the open findings and reviews only the new commits. A previous open blocking finding missing from the new result is carried over as open.
- **Label changes** re-judge the last result without a new review, in their own concurrency group, so they never cancel a running review.
- **Dependabot** pull requests pass without a review.
- **Outcome labels:** each run leaves exactly one of `ai-review: clean`, `ai-review: fixed` or `ai-review: overridden` on a passing PR, and none on a failing one, from the review history kept in the summary comment. They are for reporting only and are never set by hand ([operations/code-review.md](../../operations/code-review.md#labels)).
- **Switch:** the repository variable `AUTO_REVIEW`. Unset or `on` runs the review; `off` skips it and the check fails with "waiting for human review" until the owner adds `review-override`.
- The action restores `.claude/` from the base branch, so a PR cannot change the reviewer that judges it. The output schema is also read from the base commit.
- The Claude GitHub App runs only a workflow file identical to the one on `main`. A PR that changes `code-review.yml` gets no AI review: the check reports "did not finish" and waits for the owner's `review-override`.

## Human Approval

Defined in [.github/workflows/human-approval.yml](../../../.github/workflows/human-approval.yml). One job, `human-approval`, runs [scripts/human_approval.py](../../../scripts/human_approval.py) on every pull request to `main` (opened, synchronize, reopened, labeled, unlabeled). It fails when the PR touches a path listed in [.github/human-approval.json](../../../.github/human-approval.json), or makes a protected change found in the diff (new library, Docker base image, lowered coverage threshold, disabled lint rule, skipped test, destructive migration), unless the PR has the `owner-approved` label. On a new push to a gated PR the job removes the label.

Both gates count their label only when an approver added it: [scripts/approval_labels.py](../../../scripts/approval_labels.py) reads the PR's issue events and drops `owner-approved` or `review-override` unless its last `labeled` event was made by a login in `approvers` in [.github/human-approval.json](../../../.github/human-approval.json). Both read the script and the list from the base branch. If the events cannot be read, the label does not count. Decision: [ADR-009](../../adr/009-agent-github-identity-and-owner-only-approval-labels.md). The full list is in [operations/code-review.md](../../operations/code-review.md#what-needs-your-approval-human-approval).

- It runs on `pull_request_target`: the workflow, the script and the rules come from the base branch, so a PR cannot weaken them. It never checks out or runs PR code: it fetches the PR head as data and only reads blobs and diffs with git.
- The rules file is read at the base commit; the PR that first adds it falls back to the working-tree copy.

## Ship

Defined in [.github/workflows/ship.yml](../../../.github/workflows/ship.yml), started only by `workflow_dispatch`: by hand with a Linear issue code and a `release` box, or after a PRD merge by [.github/workflows/ship-trigger.yml](../../../.github/workflows/ship-trigger.yml) (`anthropics/claude-code-action` rejects the `push` event, CAP-44). Ship trigger runs on a push to `main` that changes `.prd/**` (the merge of a PRD pull request is its approval, CAP-39): [scripts/ship_trigger.py](../../../scripts/ship_trigger.py) finds each PRD the push made approved (rules in [operations/ship.md](../../operations/ship.md#what-starts-a-run-on-a-merge)) and logs why any other `.prd/` change starts nothing; it then starts one Ship run with `GITHUB_TOKEN` (permission `actions: write`), passing the approved issue codes, their PRD paths and the merger (`merged_by`). In Ship, the `resolve` job lists one entry per issue code. In a run started by `github-actions[bot]`, the merger must be an approver (`allowed_bots: github-actions` lets the action run for it); in any other run, the person who started it must be. Runs are titled `Ship CAP-n (merged by <login>)` or `Ship CAP-n (started by <login>)`. The `ship` job runs once per listed issue, one at a time. It runs the [`ship`](../../../.claude/skills/ship/SKILL.md) skill with `anthropics/claude-code-action` (model `opus`), which takes the issue from its approved PRD to a merged pull request, and cuts a release when asked. Who does what and the setup: [operations/ship.md](../../operations/ship.md). Decision: [ADR-010](../../adr/010-run-the-ship-agent-in-github-actions.md).

- **Who can start it:** only a login in `approvers` in [.github/human-approval.json](../../../.github/human-approval.json): the pusher on `main` (who merged the PRD) or the one who started it by hand. A push by anyone else lists no issue. The first step also checks the issue code and that the three secrets exist, and names what is missing.
- **Identity:** the action gets the bot's token (`AGENT_GITHUB_TOKEN`) as `github_token`, with `bot_name: tghcastro-bot` and the bot's user id (looked up with `GITHUB_TOKEN`). Commits, pushes, the PR, auto-merge and the release tag are made as `tghcastro-bot`, and its pushes start the PR workflows (pushes made with `GITHUB_TOKEN` start none). The job's own `GITHUB_TOKEN` has `contents: read` only.
- **Tools:** read and edit files, sub-agents, and `Bash` limited to `pnpm`, `node`, `npx playwright`, `git`, `gh pr`, `gh run`, `python3`, `scripts/release.sh` and basic file commands. Force pushes, deleting branches or tags, turning auto-merge off and editing PR labels are denied. The repository's `.claude/settings.json` deny rules also apply.
- **Secrets in steps:** none is set before `pnpm install`, so install scripts never see one. `LINEAR_API_KEY` is set only on the start-comment step, the Claude Code step and the report step. The `resolve` job uses no secret.
- **Start comment:** before Claude Code starts, the job posts `Ship run started on CAP-n` on the Linear issue, with how it started and the run link. If the comment fails, the run goes on with a warning.
- **One run at a time:** the `ship` job has `concurrency: ship`, never cancelled by a second run, and `max-parallel: 1` for two issues from one push. The concurrency group sits on the `ship` job only, so a `.prd/` push that starts nothing never enters the queue. GitHub keeps one waiting job per group: a third replaces the waiting one, which is then started again by hand.
- **Report:** the last step always runs. It writes the outcome and the cost Claude Code reported to the step summary. When the skill did not report `merged`, `released` or `stopped` (time limit, crash), it posts the stop comment on the Linear issue with [scripts/linear.py](../../../scripts/linear.py) and fails the job.
- **Time:** the Claude Code step stops at 110 minutes, under the job's 120, so the report step still runs.

## Triggers

| Event | Jobs that run |
|---|---|
| Pull request to `main` | test, security, build (no publish) |
| Push to `main` | test, security, build, publish |
| Push of a tag matching `v*.*.*` | test, security, build, publish, release |

`spec-gates` runs on pull requests to `main` only (opened, synchronize, reopened, edited), in its own workflow. `code-review` (pull_request) and `human-approval` (pull_request_target) run on pull requests to `main` only, also when a label is added or removed, each in its own workflow. `ship-trigger` runs on a push to `main` that changes `.prd/**`; `ship` runs only by `workflow_dispatch` (started by `ship-trigger` or by hand).

Concurrent runs are cancelled for pull requests only. Runs on `main` and on tags always finish.

## Job Time Limits

Every job declares `timeout-minutes`, so a hung job ends on its own instead of running for the 6-hour default and holding the concurrency group.

| Job | Workflow | Limit (minutes) |
|---|---|---|
| test | ci-cd.yml | 15 |
| security | ci-cd.yml | 10 |
| build | ci-cd.yml | 20 |
| publish | ci-cd.yml | 15 |
| release | ci-cd.yml | 10 |
| spec-gates | spec-gates.yml | 20 |
| code-review | code-review.yml | 20 |
| human-approval | human-approval.yml | 5 |
| trigger | ship-trigger.yml | 5 |
| resolve | ship.yml | 5 |
| ship | ship.yml | 120 (the Claude Code step: 110) |
| Analyze | codeql.yml | 30 |

## Image Registry and Tags

Images are published to GitHub Container Registry at `ghcr.io/tghcastro/capital-care-v2`.

| Trigger | Image tags |
|---|---|
| Push to `main` | `latest`, `sha-<7-char-sha>` |
| Push of tag `v1.2.3` | `1.2.3`, `1.2`, `sha-<7-char-sha>` (no `latest`) |

- The git tag `vX.Y.Z` is the source of truth for versions. Version fields in `package.json` are not edited for releases.
- A release tag must point at a commit reachable from `origin/main`. The publish job checks this with `git merge-base --is-ancestor` and fails before pushing otherwise.
- Every publish includes a build provenance attestation for the pushed image digest.
- Production (the `prod` Compose profile) runs a release version from `PRD_IMAGE_TAG`, never `latest`. When it is unset, the image tag defaults to `unset-PRD_IMAGE_TAG`, which does not exist, so the pull fails and names the variable.

## Releases

Decided in [ADR-007](../../adr/007-release-policy.md). Who may cut a release, and when the agent stops instead, is the [release policy](../../workflow.md#release-policy) (RP-1).

- **When:** in batches, when the owner asks for a release. Merges to `main` publish `latest` and `sha-<sha>` only.
- **How:** [scripts/release.sh](../../../scripts/release.sh) `[--dry-run] [<version>]`. It refuses uncommitted changes, fast-forwards `main` to `origin/main`, picks the version, prints the release notes, creates the annotated tag `v<version>` and pushes it. `--dry-run` prints the version and the notes and creates nothing.
- **Version:** with no version given, it comes from the non-merge commits since the newest `vX.Y.Z` tag reachable from `main`, by their Conventional Commit type ([git.md](./git.md#commit-messages)):

  | Commits since the last release | Bump | Without a version, the script |
  |---|---|---|
  | A breaking change (`type!:` or a `BREAKING CHANGE:` footer) | major | refuses: the owner chooses the version, also to stay on `0.x` |
  | At least one `feat` | minor | releases |
  | At least one `fix` | patch | releases |
  | Only `chore`, `docs`, `test`, `refactor` | none | refuses: nothing to release |

  An explicit version must be `MAJOR.MINOR.PATCH` and higher than the last release.
- **Release notes:** made by `release_notes.py notes --tag <tag>` from the commits since the previous release tag. They list the **closed issues** (every `CAP-n` after `Closes`, `Fixes` or `Resolves` in a commit body: with squash merge, the pull request description is the body), then the commit subjects grouped as Breaking changes, Features, Fixes and Other changes, then the image and a compare link. `Refs CAP-n` links an issue without listing it as closed. The same notes are in the GitHub Release and in the script's output.
- **After the tag:** the pipeline publishes `<version>`, `<major>.<minor>` and `sha-<sha>` (not `latest`), then the release job smoke-checks the published image and creates the GitHub Release.
- **A failed release:** a pushed tag is never moved or deleted. If the release job fails after publish, re-run it; if the code is at fault, the fix ships as the next patch release.
- **Database safety:** the image's migration step (`dist/migrate.js`, run before the server starts) backs up the database before it applies a pending migration, so deploying a release with a new migration always leaves a backup in the backups folder. If the backup fails, no migration runs and the container exits. See [backup and restore](../../operations/backup-and-restore.md#backup-before-migrations).
- **Deploy:** not automated. The owner sets `PRD_IMAGE_TAG` to the new version on the production host and runs `docker compose --profile prod up -d`.
- **Tests:** `scripts/test_release_notes.py` runs with the other script tests in `spec-gates`; `scripts/__test__/release.test.ts` runs `release.sh` against a throwaway repository in the `node` Vitest project.

## Security Policy

- **Audit gate:** `critical` advisories in production dependencies block the pipeline. Lower severities are reported but do not block. `zod` has a `high` advisory whose fix is a major upgrade, so `high` is not a gate.
- **Permissions:** every workflow defaults to `contents: read`. Each job grants only what it needs. Only the publish job can write packages and attestations. Only the release job can write repository contents (to create the GitHub Release); it reads packages to pull the published image. `code-review` and `human-approval` can write pull requests (comments and removing their labels) and read issues (who added each label); `code-review` also gets `id-token: write` for the Claude GitHub App.
- **Checkout credentials:** every `actions/checkout` step sets `persist-credentials: false`, so the `GITHUB_TOKEN` is not left in `.git/config` for later steps. The publish job's `git fetch origin` works because the repository is public.
- **Secrets:** three. `CLAUDE_CODE_OAUTH_TOKEN` (the owner's Claude subscription token), used by `code-review` and `ship`. `AGENT_GITHUB_TOKEN` (the fine-grained token of `tghcastro-bot`: this repository only, Contents and Pull requests read and write, Actions and Commit statuses read, no Workflows or Administration) and `LINEAR_API_KEY` (the owner's Linear personal API key), used only by `ship` ([ADR-010](../../adr/010-run-the-ship-agent-in-github-actions.md)). Everything else uses the built-in `GITHUB_TOKEN`. Repository variable: `AUTO_REVIEW` (see [Code Review](#code-review)).
- **Untrusted input:** event text (titles, labels, logins) reaches `run:` scripts only through `env:`, never interpolated into the script.
- **Action pinning:** every third-party action is pinned to a full commit SHA, with the release version in a trailing comment. Dependabot proposes updates to the pins.
- **CodeQL:** [.github/workflows/codeql.yml](../../../.github/workflows/codeql.yml) analyzes the TypeScript source on pull requests, pushes to `main`, and weekly. Code scanning default setup is disabled, because it conflicts with the workflow file.

## Dependency Overrides

`pnpm-workspace.yaml` pins two dev-only transitive packages whose parents have no release that clears their advisories yet, so `pnpm audit` reports no vulnerabilities:

- `@esbuild-kit/core-utils>esbuild` to `^0.25.12` (GHSA-67mh-4wv8-2f99, reached through `drizzle-kit`).
- `minimatch@>=10.0.0 <11.0.1` to `^11.0.8` (GHSA-g3hv-75wg-m249, reached through ESLint). `11.0.9` is newer than the repository's `minimumReleaseAge`, so the range resolves to `11.0.8`.

Remove an override when its parent package depends on a fixed version.

## Dependency Updates

Dependabot is configured in [.github/dependabot.yml](../../../.github/dependabot.yml) for three ecosystems: npm (the pnpm workspace), GitHub Actions, and Docker. Each runs weekly, waits 3 days after a release before proposing it, and keeps at most 5 pull requests open. npm minor and patch updates are grouped into one pull request.

Known limitation: the Dockerfile reads its Node version from `ARG NODE_VERSION`, which Dependabot may not parse. Node base image updates may need to be made by hand.
