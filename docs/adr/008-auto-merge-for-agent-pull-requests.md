# ADR-008: Auto-Merge for Agent Pull Requests

- **Date**: 2026-11-29
- **Status**: Proposed (the owner confirms it by merging the pull request for [CAP-40](https://linear.app/tghcastro/issue/CAP-40/auto-merge-rule-for-agent-pull-requests))
- **Deciders**: tghcastro (owner), with the Claude Code agent that wrote the proposal
- **Tags**: workflow, agents, ci, git

## Context and Problem Statement

The owner merges every pull request by hand, so an agent cannot take a feature to a release alone (CAP-41). [ADR-004](004-plan-auto-approval-policy.md) already lets the agent merge once every required check passes, and [ADR-006](006-human-approval-and-review-gates.md) added the `code-review` and `human-approval` checks so that a merge without the owner is safe. What is missing is the mechanism and a rule that leaves no room for judgment: when may an agent pull request merge, who presses the button, and how do CI, permissions, `.claude/` and `docs/adr/` changes keep waiting for the owner?

## Decision Drivers

- An agent PR that meets the rule merges with no owner action.
- A PR that touches CI, permissions, `.claude/` or `docs/adr/` waits for the owner, even when green.
- The rule is enforced by GitHub, not by the agent remembering to wait for checks.
- A merge to `main` still triggers the `CI/CD` workflow that publishes the image.
- No new secret, token or bypass actor.

## Considered Options

- **A.** The agent turns on GitHub auto-merge (squash) on each PR it opens; GitHub merges when the `main` ruleset is satisfied.
- **B.** A workflow turns on auto-merge for every PR from a `claude/` branch, with `GITHUB_TOKEN`.
- **C.** The agent waits for the checks and merges the PR itself.
- **D.** A GitHub merge queue.

## Decision Outcome

Chosen option: **A**, written as rule **MP-1** in [`docs/workflow.md`](../workflow.md#merge-policy).

- Right after opening a PR, the agent turns on auto-merge with the squash method. GitHub merges only when every required check of the `main` ruleset is green and the branch is up to date. The required checks carry the rule: `spec-gates` (the feature's `verification.md` passes), `code-review` (no open blocking finding) and `human-approval` (no protected change, or the owner's `owner-approved` label), plus `test`, `security`, `build` and `CodeQL / Analyze`.
- `human-approval` already gates CI, `docs/adr/`, `.claude/settings.json` and `.claude/skills/`. Its path list grows to all of `.claude/`, so every file that sets the agent's permissions, hooks or skills waits for the owner.
- On a gated PR, auto-merge stays on: the owner's `owner-approved` label is the go-ahead, and the PR merges once the label is added and every check is green.
- The agent never merges by hand (the one exception: GitHub refuses auto-merge because the PR is already mergeable, so the rule already holds), never turns auto-merge off to get around a check, and stops (SC-9 or SC-7) when a gate waits for the owner or auto-merge cannot be turned on.

### Positive Consequences

- No owner action for the common PR: green checks are enough.
- The merge condition is the ruleset, the same for owner and agent; the agent cannot merge early.
- The merge runs as the owner's account, so the push to `main` starts `CI/CD` and publishes the image.

### Negative Consequences

- "Agent PR" is a policy, not something GitHub can see: the agent and the owner share one account until [CAP-42](https://linear.app/tghcastro/issue/CAP-42/give-the-agent-its-own-github-identity).
- Auto-merge does not update a branch that falls behind `main`. The agent must update it, and on a gated PR that push removes `owner-approved`.
- Adding `owner-approved` now merges the PR at once; the owner who wants to approve but hold the merge turns auto-merge off first.
- The repository setting "Allow auto-merge" must be on; it is not a file in this repository.

## Pros and Cons of the Options

### A. Agent turns on auto-merge ✅ Chosen

- ✅ GitHub enforces the rule; works from cloud sessions (GitHub MCP tools) and local ones (`gh pr merge --auto --squash`)
- ✅ The merge triggers the `main` workflows
- ❌ Relies on the agent turning it on; a PR without it simply waits

### B. Workflow with `GITHUB_TOKEN` ❌

- ✅ Automatic for every `claude/` branch
- ❌ A merge made with `GITHUB_TOKEN` does not trigger other workflows, so `CI/CD` would not publish the image for that commit
- ❌ Branch names are a weak signal of who opened the PR

### C. Agent merges itself ❌

- ❌ The agent must poll the checks, and a mistake merges before a check finishes

### D. Merge queue ❌

- ✅ Solves branches falling behind `main`
- ❌ Every required workflow must also run on `merge_group`; too much change for a solo repository with few parallel PRs

## Links

- [ADR-004](004-plan-auto-approval-policy.md) (what the PRD approval authorizes), [ADR-005](005-agent-stop-and-notify-policy.md) (stop and notify), [ADR-006](006-human-approval-and-review-gates.md) (review gates)
- [`docs/workflow.md`](../workflow.md#merge-policy), [`git.md`](../tech/definitions/git.md#auto-merge), [`operations/code-review.md`](../operations/code-review.md)
- Linear: CAP-40; blocks CAP-41 (orchestrator skill); related CAP-42
