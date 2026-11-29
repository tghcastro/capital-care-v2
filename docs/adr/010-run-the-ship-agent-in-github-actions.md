# ADR-010: Run the Ship Agent in GitHub Actions as the Agent's Account

- **Date**: 2026-11-29
- **Status**: Proposed (the owner confirms it by merging the pull request for [CAP-41](https://linear.app/tghcastro/issue/CAP-41/orchestrator-skill-ship-cap-n)). Supersedes step 2 of the stop steps in [ADR-005](005-agent-stop-and-notify-policy.md) (the agent's own Slack post) and the "token only on local machines" rule of [ADR-009](009-agent-github-identity-and-owner-only-approval-labels.md).
- **Deciders**: tghcastro (owner), with the Claude Code agent that wrote the proposal
- **Tags**: workflow, agents, ci, security

## Context and Problem Statement

The `ship` skill (CAP-41) chains plan, checks, build, verification, pull request, merge and release for one issue. The owner's goal: approve the PRD, and the build runs by itself, with no Codespace and no local session. A Claude Code cloud session reaches GitHub only as the owner, so its PRs can clear the owner-only labels by policy alone (ADR-009). Where does the run happen, as which account, and how does it tell the owner it stopped?

## Decision Drivers

- No owner action between the PRD approval and the merge, except at a stop.
- The run acts as `tghcastro-bot`, so a label it adds never clears a gate (ADR-009).
- The PR checks must run on the agent's pushes. Pushes made with the workflow's own `GITHUB_TOKEN` start no workflow.
- Every stop reaches the owner within minutes (ADR-005).
- As few new secrets as possible, each one scoped to the step that uses it.

## Considered Options

- **A.** A `Ship` workflow in GitHub Actions runs Claude Code (`anthropics/claude-code-action`, already used by `code-review`) with the bot's fine-grained token. Stops and the run summary go to Linear with a Linear API key. Linear's Slack integration forwards them to `#capital-care`.
- **B.** Like A, plus a Slack incoming webhook, so the agent also posts to Slack itself, as ADR-005 says.
- **C.** Claude Code cloud sessions started by hand, acting as the owner.

## Decision Outcome

Chosen option: **A**.

- **Workflow:** [`.github/workflows/ship.yml`](../../.github/workflows/ship.yml), started by hand by an approver in [`.github/human-approval.json`](../../.github/human-approval.json) with the issue code and a "release" box. One run at a time. CAP-39 adds the start on a PRD merge.
- **Identity:** the action gets `AGENT_GITHUB_TOKEN`. That is the bot's fine-grained token, limited to this repository, with no Workflows or Administration permission. Commits, pushes, the PR, auto-merge and the release tag are made as `tghcastro-bot`.
- **Notifications:** one channel, the Linear issue. `LINEAR_API_KEY` (the owner's personal key, free on every Linear plan) is given only to the Claude Code step and the report step, through [`scripts/linear.py`](../../scripts/linear.py). The agent no longer posts to Slack: Linear forwards the comment.
- **Safety net:** when the run ends without a summary or a stop (time limit, crash), the workflow's last step posts the stop on the issue itself.
- **Limits:** each run, including one resumed after a stop, has its own clock and fix-attempt counts; only the owner starts a resumed run. The job stops Claude Code at 110 minutes, so a `wall_time` above that needs a workflow change. The run cannot read its own cost while it runs. The workflow writes the total cost Claude Code reports into the step summary.

Option B adds a second secret to send a message that Linear already forwards. Option C keeps the owner in every run and keeps the label gap of ADR-009 open.

### Positive Consequences

- After the PRD, the owner acts only at a stop, on the gated labels, and to deploy.
- Agent PRs from the Ship workflow are authored by the bot, so ADR-009's label check holds for them.
- The bot's pushes start CI, `code-review`, `human-approval` and `spec-gates` as usual.

### Negative Consequences

- Two new repository secrets (`AGENT_GITHUB_TOKEN`, `LINEAR_API_KEY`). Each one is readable by anyone who can change a workflow on `main`, and changing workflows is a protected change.
- Text in the issue or PR is untrusted input to a session that holds both tokens. The skill treats such text as data, the tools are limited, force pushes and label edits are blocked, and the token has no Workflows permission. A prompt injection could still misuse what the bot is allowed to do.
- Linear comments show as the owner, because a Linear API key belongs to a person.
- If Linear's Slack integration stops forwarding comments, stops reach the owner only in Linear.
- The run uses the owner's Claude subscription (`CLAUDE_CODE_OAUTH_TOKEN`). The cost limit cannot be enforced during a run.

## Pros and Cons of the Options

### A. Actions, bot token, Linear only ✅ Chosen

- ✅ No person and no machine of the owner in the loop
- ✅ One notification channel, one new secret for it
- ❌ Depends on Linear's Slack integration for the Slack message

### B. Actions, plus a Slack webhook ❌

- ✅ Matches ADR-005 word for word
- ❌ A third secret for a message Linear already forwards

### C. Cloud sessions as the owner ❌

- ✅ No new secret
- ❌ The owner starts and watches every run; the label gap stays open

## Links

- Supersedes: step 2 of [ADR-005](005-agent-stop-and-notify-policy.md) (Slack post); the token rule of [ADR-009](009-agent-github-identity-and-owner-only-approval-labels.md)
- Related: [ADR-004](004-plan-auto-approval-policy.md), [ADR-007](007-release-policy.md), [ADR-008](008-auto-merge-for-agent-pull-requests.md)
- [`docs/operations/ship.md`](../operations/ship.md), [`ci-cd.md`](../tech/definitions/ci-cd.md#ship), [`.claude/skills/ship/SKILL.md`](../../.claude/skills/ship/SKILL.md)
- Linear: CAP-41; next CAP-39
