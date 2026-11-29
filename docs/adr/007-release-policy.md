# ADR-007: Release Policy

- **Date**: 2026-11-29
- **Status**: Proposed (the owner confirms it by merging the pull request for [CAP-37](https://linear.app/tghcastro/issue/CAP-37/release-policy-versions-and-release-notes))
- **Deciders**: tghcastro (owner), with the Claude Code agent that wrote the proposal
- **Tags**: release, ci-cd, workflow, agents

## Context and Problem Statement

A release is a tag pushed by hand with `scripts/release.sh <version>`. Nothing says when to release, how to pick the version, or what the release notes contain, and no GitHub Release is published. Production pulls `latest`, so every merge to `main` reaches it on the next `up`, and the image applies migrations on start with no backup. SC-8 in [ADR-005](005-agent-stop-and-notify-policy.md) stops an agent at every release, so the orchestrator (CAP-41) cannot finish a release alone. When is a release cut, how is its version chosen, who may cut it, and what protects the data when it is deployed?

## Decision Drivers

- The agent can cut a release with no owner input when the policy allows it.
- Each release lists the `CAP-n` issues it closes.
- The version is derived from the commits, not chosen by hand each time.
- A breaking change, and leaving `0.x`, stay the owner's call.
- Production runs only a released, smoke-checked image, and a deploy never runs a migration without a backup.

## Considered Options

Cadence:

- **C1.** Release after every merged `feat` or `fix` pull request.
- **C2.** Batch: release when the owner asks.
- **C3.** Batch: release weekly when `main` has unreleased `feat` or `fix` commits.

Agent authority:

- **A1.** The agent may cut patch and minor releases; a major version stops for the owner.
- **A2.** The agent may cut any release.
- **A3.** The agent may cut patch releases only.

Database safety:

- **D1.** The migration step backs up an existing database before it applies a pending migration, and applies nothing if the backup fails.
- **D2.** A manual "take a backup first" step in the deploy instructions.

Production image:

- **P1.** Production runs a release version set in `PRD_IMAGE_TAG`.
- **P2.** Production keeps tracking `latest`.

## Decision Outcome

Chosen: **C2, A1, D1, P1**, defined in [`ci-cd.md`](../tech/definitions/ci-cd.md#releases) and, for the agent's authority, in [`docs/workflow.md`](../workflow.md#release-policy).

- A release is cut when the owner asks for one. The request is the go-ahead: the agent chooses the version, writes no notes by hand and asks nothing more, unless the policy needs the owner (RP-1).
- `scripts/release.sh` derives the version from the commits since the last release tag: a breaking change asks for a major version, a `feat` for a minor, a `fix` for a patch. It refuses on its own a major version and a release with no `feat` or `fix`; the owner then passes the version.
- On the tag, the pipeline publishes the image, pulls it back from GHCR for a smoke check, and creates the GitHub Release with notes made from the commits, including the `CAP-n` issues closed by `Closes`, `Fixes` or `Resolves`.
- `migrate.js` backs up an existing database before it applies a pending migration (CAP-24 backup, `-pre-migrate` suffix). If the backup fails, no migration runs and the container does not start.
- The `prod` Compose profile runs `PRD_IMAGE_TAG`, a release version; unset, the pull fails.

SC-8 still stops the agent at a release the owner did not ask for, at a major version, at a deploy and at a production data change.

### Positive Consequences

- The orchestrator can finish "release" alone in the common case.
- Versions and notes are reproducible from the history; the `CAP-n` list comes from the same keywords Linear uses to close issues.
- Production changes only when the owner deploys a release, and every schema change on it has a backup taken just before.
- The published image is checked as users pull it, not only as built.

### Negative Consequences

- Release notes are only as good as the squash commit subjects and the `Closes CAP-n` lines in the pull request descriptions.
- A failed release job leaves a pushed tag with an image but no GitHub Release; the fix is a new patch release or re-running the job, not moving the tag.
- With a missing or root-owned backups folder, a release that adds a migration does not start on production until the folder is fixed. This is intended: no migration without a backup.
- `latest` still moves on every merge to `main`, for anyone who pulls it outside production.

## Pros and Cons of the Options

### C1. Release after every feat or fix ❌

- ✅ Smallest possible releases
- ❌ Many releases the owner never deploys; the owner chose to batch

### C2. Release on request ✅ Chosen

- ✅ The owner controls when a release exists; the agent does the work once asked
- ❌ Unreleased changes can pile up on `main` until someone asks

### C3. Weekly batch ❌

- ✅ Predictable rhythm
- ❌ Needs a schedule and a rule for weeks with nothing worth releasing

### A1. Patch and minor ✅ Chosen

- ✅ The usual release needs no owner input
- ✅ A breaking change, and the move to `1.0.0`, stay with the owner

### A2. Any bump ❌

- ❌ The agent could leave `0.x` or publish a breaking change unasked

### A3. Patch only ❌

- ❌ Every feature release would stop for the owner, which defeats the goal

### D1. Automatic backup in the migration step ✅ Chosen

- ✅ Covers every deploy, including a restore of an older backup followed by a start
- ❌ A code change in the migration step, and a deploy fails when backups cannot be written

### D2. Manual runbook step ❌

- ✅ No code
- ❌ Relies on the owner remembering, at the moment it matters most

### P1. Pin production to a release ✅ Chosen

- ✅ Production runs only images that went through the release smoke check
- ❌ One more variable to set on the host

### P2. Keep `latest` ❌

- ❌ Releases would not change what production runs

## Links

- Policy: [`ci-cd.md`](../tech/definitions/ci-cd.md#releases), [`docs/workflow.md`](../workflow.md#release-policy)
- Refines: [ADR-005](005-agent-stop-and-notify-policy.md) (SC-8)
- Builds on: CAP-24, [backup and restore](../operations/backup-and-restore.md)
- Issue: [CAP-37](https://linear.app/tghcastro/issue/CAP-37/release-policy-versions-and-release-notes); blocks CAP-41 (orchestrator skill)
