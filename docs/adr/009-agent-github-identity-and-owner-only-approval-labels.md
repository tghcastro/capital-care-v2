# ADR-009: Agent GitHub Identity and Owner-Only Approval Labels

- **Date**: 2026-11-29
- **Status**: Proposed (the owner confirms it by merging the pull request for [CAP-42](https://linear.app/tghcastro/issue/CAP-42/give-the-agent-its-own-github-identity)). Supersedes the label policy of [ADR-006](006-human-approval-and-review-gates.md) ("labels enforced by policy").
- **Deciders**: tghcastro (owner), with the Claude Code agent that wrote the proposal
- **Tags**: workflow, agents, ci, security

## Context and Problem Statement

[ADR-006](006-human-approval-and-review-gates.md) clears the two review gates with owner-only labels: `owner-approved` (`human-approval`) and `review-override` (`code-review`). Agent PRs were opened under the owner's account, so GitHub could not tell who added a label: an agent acting as the owner could clear its own gate, and only policy stopped it. [ADR-008](008-auto-merge-for-agent-pull-requests.md) then let agent PRs merge with no owner action, which makes that gap matter more. How does the owner's approval become something the agent cannot give itself?

## Decision Drivers

- An approval the agent gives itself must not clear a gate.
- Enforced by GitHub data, not by the agent remembering a rule.
- Agent PRs from cloud sessions keep working. A Claude Code cloud session reaches GitHub only through the owner's linked account, so those PRs are still authored by the owner.
- No new secret in CI, no bypass actor in the `main` ruleset.

## Considered Options

- **A.** An agent account (`tghcastro-bot`) plus a check of **who added the label**: a gate label counts only when its last `labeled` event was made by an approver listed in `.github/human-approval.json`. `CODEOWNERS` asks for the owner's review.
- **B.** An agent account plus GitHub code-owner review: `CODEOWNERS` and **Require review from Code Owners** in the `main` ruleset; the label kept only for content rules (new library, base image, lowered coverage, ...).
- **C.** Status quo: labels enforced by policy.

## Decision Outcome

Chosen option: **A**.

- **Agent identity:** the machine user `tghcastro-bot`, a collaborator with the **Write** role (never Maintain or Admin). Local Claude Code sessions sign in to `gh` and git as the bot. Cloud sessions still act as the owner (see consequences).
- **Approvers:** `.github/human-approval.json` gains `"approvers": ["tghcastro"]`. [`scripts/approval_labels.py`](../../scripts/approval_labels.py) reads the PR's issue events and drops `owner-approved` or `review-override` unless an approver added it last. Both workflows run it before deciding: `human-approval` from the base branch (`pull_request_target`), `code-review` with the script and the list read from the base commit. It fails closed: if the events cannot be read, the label does not count.
- **CODEOWNERS:** [`.github/CODEOWNERS`](../../.github/CODEOWNERS) lists the owner for the same protected paths, so GitHub requests the owner's review on a bot PR. A unit test keeps it in sync with `human-approval.json`. Code-owner review is **not** required in the ruleset.
- The label rules from ADR-006 stay: only the owner adds them, a new push removes them, and the agent stops with SC-9 when a gate waits.

Option B was rejected for now: GitHub never lets an author approve their own PR, so every protected-path PR authored as the owner (every cloud-session PR, and the owner's own PRs) could not merge, unless the owner became a bypass actor, which also skips the required checks. Option C leaves the gap open.

### Positive Consequences

- A PR opened by `tghcastro-bot` cannot clear `human-approval` or `code-review` by itself: the label it adds is ignored, and the step summary says why.
- The owner's flow does not change: review, then add the label.
- The rule is tested and lives in files the gates themselves protect.

### Negative Consequences

- The gap stays open for work done **as the owner's account**, which today includes every cloud session: GitHub records the owner as the label's author, so the check accepts it. There, the labels are still enforced by policy (and by the Claude Code deny rules).
- A GitHub-native approval is not required yet: the owner's approval is a label checked by a workflow, not a pull request review.
- The bot account is one more credential for the owner to keep: its token lives only on the machines that run local agent sessions.
- If the issue events API lags behind the `labeled` event, the label is ignored once; re-running the check fixes it.

## Pros and Cons of the Options

### A. Bot account plus who-added-the-label check ✅ Chosen

- ✅ Works for PRs authored by the bot and by the owner
- ✅ No ruleset change, no bypass actor
- ❌ Owner-authored PRs (cloud sessions) still rely on policy

### B. Required code-owner review ❌

- ✅ The approval is a native GitHub review
- ❌ Blocks every protected-path PR authored as the owner, or needs a bypass actor that also skips the checks
- ❌ Content rules still need the label, so two approval mechanisms

### C. Status quo ❌

- ❌ An agent acting as the owner can clear its own gate

## Links

- Supersedes: the label policy of [ADR-006: Human Approval and Review Gates](006-human-approval-and-review-gates.md)
- Related: [ADR-008](008-auto-merge-for-agent-pull-requests.md) (auto-merge), [ADR-005](005-agent-stop-and-notify-policy.md) (stop and notify)
- [`docs/operations/code-review.md`](../operations/code-review.md), [`git.md`](../tech/definitions/git.md#agent-identity), [`ci-cd.md`](../tech/definitions/ci-cd.md#human-approval)
- Linear: CAP-42; related CAP-35, CAP-40
- When every agent session runs as the bot, revisit option B.
