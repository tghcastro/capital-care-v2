# Code Review and Human Approval

How pull requests are reviewed before they merge: what the two checks do, what every label means,
how to read and clear the checks, and how to turn the automated review off and on. Written for the
owner.

Decisions: [ADR-006](../adr/006-human-approval-and-review-gates.md) and
[ADR-009](../adr/009-agent-github-identity-and-owner-only-approval-labels.md). Pipeline details:
[ci-cd.md](../tech/definitions/ci-cd.md#code-review).

## How it works

Every pull request to `main` gets two checks, both required before a merge:

| Check            | Question it answers                                                                                                                                                    | Who decides                                                                                                                                          | Passes when                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `code-review`    | Does the code follow `docs/tech/definitions/` and the accepted ADRs? An AI reviewer (the [`pr-review`](../../.claude/skills/pr-review/SKILL.md) skill) reads the diff. | A model, held to strict rules                                                                                                                        | No open blocking finding, or the owner adds `review-override` |
| `human-approval` | Does the PR make a change that always needs a person? (list below)                                                                                                     | Fixed rules in [`.github/human-approval.json`](../../.github/human-approval.json) and [`scripts/human_approval.py`](../../scripts/human_approval.py) | No protected change, or the owner adds `owner-approved`       |

Agent PRs have GitHub auto-merge on ([merge policy](../workflow.md#merge-policy)): a PR merges by
itself as soon as both checks and every other required check are green. On a PR that waits for you,
adding the label is therefore also the go-ahead to merge. To approve without merging, turn
auto-merge off on the PR (**Disable auto-merge**) before adding the label.

The two checks are independent: one never clears the other. Both **fail closed**: when they cannot
decide, the PR waits for you. When a check waits for you, the agent stops, posts in Linear and
`#capital-care` (stop condition SC-9 in
[workflow.md](../workflow.md#stop-conditions-and-owner-notification)) and leaves the PR open.

```mermaid
flowchart TD
    PR[PR opened or pushed]

    subgraph human-approval
        HA{Protected change?}
        HA -->|no| HAok[Passes]
        HA -->|yes| HAwait[Waits for the owner]
        HAwait -->|owner adds owner-approved| HAok
    end

    subgraph code-review
        SW{AUTO_REVIEW}
        SW -->|on or unset| AI[AI review]
        SW -->|off| CRwait[Waits for the owner]
        AI -->|no open blocking finding| CRok[Passes]
        AI -->|blocking finding| Fix[Agent or owner fixes and pushes]
        Fix --> AI
        AI -->|"no result, or the owner<br/>disagrees with a finding"| CRwait
        CRwait -->|owner adds review-override| CRok
    end

    PR --> HA
    PR --> SW
    HAok --> Merge([Both green: merge])
    CRok --> Merge
```

### What needs your approval (`human-approval`)

- **Rules:** anything under `docs/tech/`, `docs/adr/`, `docs/workflow.md`, or any `AGENTS.md`.
- **Guardrails:** `.github/workflows/`, `.github/dependabot.yml`, `.github/spec-gates-exempt.txt`,
  `.github/human-approval.json`, `.github/CODEOWNERS`, the gate scripts in `scripts/` and `scripts/ship_trigger.py`, everything under `.claude/`
  (permissions, hooks, skills), `.githooks/`.
- **Runtime and supply chain:** `.nvmrc`, `.npmrc`, `.pnpmfile.cjs`; a **new library** in any
  `package.json` (production or development; version bumps do not count); a changed
  `packageManager`; a new or changed override in `pnpm-workspace.yaml`.
- **Docker:** a changed `FROM` line or `NODE_VERSION` in the `Dockerfile`, or `image:` in a compose
  file.
- **Weakened quality gates:** a lowered coverage threshold, a lint rule turned off or an
  `eslint-disable` comment in JavaScript or TypeScript, a `.skip`/`.only` test.
- **One-way doors:** a migration with `DROP TABLE`, `DROP COLUMN` or `RENAME`.

The rules are read from `main`, so a PR cannot loosen the rules that judge it. Changing the list is
itself a protected change.

## Labels

Five labels take part in this flow. No other label changes a check: adding any other label only
re-runs both checks, with the same result.

| Label                   | Kind    | Who adds it    | Removed when                                  | Meaning                                                                                                                |
| ----------------------- | ------- | -------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `owner-approved`        | Gate    | **Owner only** | A new push to a gated PR (workflow)           | "I reviewed the protected changes that `human-approval` listed and approve them." Clears `human-approval`.             |
| `review-override`       | Gate    | **Owner only** | Any new push (workflow)                       | "I reviewed this PR myself: pass `code-review` despite its findings, or while the AI review is off or did not finish." |
| `ai-review: clean`      | Outcome | Workflow only  | The check fails again, or the outcome changes | The AI review passed and never raised a blocking finding.                                                              |
| `ai-review: fixed`      | Outcome | Workflow only  | The check fails again, or the outcome changes | The AI review raised blocking findings, later commits resolved all of them, and it passed.                             |
| `ai-review: overridden` | Outcome | Workflow only  | The check fails again                         | `review-override` was needed at some point. It stays even if a later push fixes everything: a human stepped in.        |

Rules for all five:

- **Gate labels** change a check's result. Only you add them; agents never add or remove them
  ([ADR-006](../adr/006-human-approval-and-review-gates.md)). Each one covers a single commit: approve
  after the last push.
- **Outcome labels** never change a result. They record how the PR got through review, for
  reporting. Only the `code-review` workflow sets them: a passing PR has exactly one, a failing PR
  has none, and Dependabot PRs get none. Nobody adds them by hand.
- **A gate label counts only when you added it.** Both checks read who added it last from GitHub
  and ignore it when that account is not in `approvers` in
  [`.github/human-approval.json`](../../.github/human-approval.json) (only `tghcastro`). A label
  added by the agent's account, `tghcastro-bot`, does nothing; the check's summary says it was
  ignored. PRs from cloud sessions are opened under your own account, so there GitHub cannot tell
  you apart from the agent and the rule is still enforced by policy
  ([ADR-009](../adr/009-agent-github-identity-and-owner-only-approval-labels.md)).

Descriptions to use when creating the labels on GitHub (each under 100 characters):

| Label                   | GitHub description                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `owner-approved`        | Owner only: I approve the protected changes human-approval flagged. A new push removes it.  |
| `review-override`       | Owner only: I reviewed this PR; code-review passes despite findings. A new push removes it. |
| `ai-review: clean`      | Set by code-review: passed the AI review with no blocking finding. Never set by hand.       |
| `ai-review: fixed`      | Set by code-review: AI found blocking issues, later commits fixed them. Never set by hand.  |
| `ai-review: overridden` | Set by code-review: the owner's review-override was needed. Never set by hand.              |

## State diagrams

### `code-review`

```mermaid
stateDiagram-v2
    direction LR
    state "Reviewing (AI)" as Reviewing
    state "Passed" as Passed
    state "Blocked: open blocking finding" as Blocked
    state "Failed: no result" as Failed
    state "Disabled: AUTO_REVIEW=off" as Disabled
    state "Overridden" as Overridden

    [*] --> Reviewing: PR opened or pushed
    [*] --> Disabled: PR opened or pushed, review off

    Reviewing --> Passed: no open blocking finding
    Reviewing --> Blocked: blocking finding
    Reviewing --> Failed: crash, timeout, limit, no token

    Blocked --> Reviewing: push (re-checks findings, reviews new commits)
    Failed --> Reviewing: push
    Passed --> Reviewing: push

    Blocked --> Overridden: owner adds review-override
    Failed --> Overridden: owner adds review-override
    Disabled --> Overridden: owner adds review-override
    Overridden --> Reviewing: push (label removed)

    Passed --> [*]: merge
    Overridden --> [*]: merge
```

| Check state | Check result | Outcome label on the PR                                                                                                                  |
| ----------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Passed      | ✅ pass      | `ai-review: clean`, or `ai-review: fixed` if a blocking finding was ever raised, or `ai-review: overridden` if an override was ever used |
| Overridden  | ✅ pass      | `ai-review: overridden`                                                                                                                  |
| Blocked     | ⛔ fail      | none                                                                                                                                     |
| Failed      | ⛔ fail      | none                                                                                                                                     |
| Disabled    | ⛔ fail      | none                                                                                                                                     |

While the review is off, a push keeps the check in **Disabled** (and removes `review-override`).
Removing `review-override` by hand sends the check back to the state it had before the override.

### `human-approval`

```mermaid
stateDiagram-v2
    direction LR
    state "Not gated: no protected change" as NotGated
    state "Waiting for the owner" as Waiting
    state "Approved" as Approved

    [*] --> NotGated: PR opened or pushed
    [*] --> Waiting: protected change found

    NotGated --> Waiting: push adds a protected change
    Waiting --> Approved: owner adds owner-approved
    Approved --> Waiting: push (label removed)
    Waiting --> NotGated: push removes every protected change

    NotGated --> [*]: merge
    Approved --> [*]: merge
```

`human-approval` sets no outcome label: `owner-approved` itself stays on a merged PR (a push only
removes it before your approval), so it already marks the PRs where you approved a protected change.

### Which outcome label

```mermaid
flowchart TD
    S{code-review passes?} -->|no| N[No outcome label]
    S -->|yes| D{Dependabot PR?}
    D -->|yes| N
    D -->|no| O{review-override<br/>ever needed?}
    O -->|yes| OV[ai-review: overridden]
    O -->|no| B{blocking finding<br/>ever raised?}
    B -->|yes| FX[ai-review: fixed]
    B -->|no| CL[ai-review: clean]
```

"Ever" comes from the history kept in the summary comment: reviews run, blocking findings raised,
override used. The comment shows it ("Reviews run: 2. Blocking findings raised so far: 1."). An
override counts only when the check would have failed without it: a `review-override` label on a
PR that passes anyway does not make it `overridden`.

## Reading a review

The reviewer posts **inline comments** on the lines involved and one **summary comment** that it
updates on every run (findings table, the rules it read, the commit it reviewed, the history).

- **`[blocking]`**: breaks a definition or an accepted ADR (the comment names the file and
  section), a security issue, or a bug with a concrete failing case. It fails the check.
- **`[suggestion]`**: anything else. It never blocks.
- **After a push**, the reviewer re-checks the open findings and reviews only the new commits.
  Fixed findings show as `resolved`. A blocking finding the reviewer forgets to mention stays open
  ("carried over"): it is never cleared by omission.

## Clearing a blocking finding

1. **Fix the code** and push. The re-review marks it resolved; the PR ends as `ai-review: fixed`.
2. **Fix the rule**: if the definition is wrong or outdated, change it in the same PR. That makes
   the PR need your `owner-approved` label too.
3. **Override** (you only): when the finding is wrong, open the PR on GitHub, check the finding and
   the rule it cites, and add `review-override`. The check re-runs in seconds and passes; the PR
   ends as `ai-review: overridden`. A new push removes the label.

If you override the same kind of finding often, adjust the definition or the skill's checklist
instead.

## Approving a protected change

1. Open the failed `human-approval` check: its summary lists each rule, file and detail.
2. Review those changes. For a new library: is it maintained, is the license fine, is it needed,
   is it in the right section? For a base image: is the tag pinned and trusted? For a rule change:
   do you agree with the new rule?
3. Add `owner-approved` yourself, signed in as `tghcastro`. A new push removes it, so approve after
   the last push. If auto-merge is on, the PR merges right away once every check is green.

On a PR opened by `tghcastro-bot`, GitHub also requests your review, because
[`.github/CODEOWNERS`](../../.github/CODEOWNERS) lists you for the protected paths. A review alone
does not clear `human-approval`: the label does. Content rules (new library, base image, ...) are not
in CODEOWNERS, so for those the failed check is the only signal.

## Reporting

GitHub searches for the data the labels give:

| Question                                | Search                                                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Merged with no human involvement at all | `is:pr is:merged label:"ai-review: clean" -label:owner-approved`, and the same with `"ai-review: fixed"` |
| AI found problems and they were fixed   | `is:pr is:merged label:"ai-review: fixed"`                                                               |
| A human had to step in on the review    | `is:pr is:merged label:"ai-review: overridden"`                                                          |
| A human approved a protected change     | `is:pr is:merged label:owner-approved`                                                                   |

`ai-review: fixed` means fixed by later commits. Until CAP-42, every push comes from your account,
so the label cannot tell an agent's fix from yours. Per-PR detail (rounds, findings, rules read) is
in each PR's summary comment.

## Turning the automated review off and on

The switch is the repository variable `AUTO_REVIEW`. It is a setting, not a file: no PR is needed,
and only a repository admin can change it.

**Turn it off**

1. On GitHub, open the repository → **Settings** → **Secrets and variables** → **Actions** →
   **Variables** tab.
2. Create the variable `AUTO_REVIEW` with the value `off` (or edit it to `off`).

**Turn it on**

1. Same page: set `AUTO_REVIEW` to `on`, or delete the variable (unset means on).
2. Push a commit, or close and reopen the PR, to start a review on PRs that are already open.

**While it is off**

- No AI review runs and no tokens are used.
- Every PR's `code-review` check fails with "Automated review is disabled: waiting for human
  review" (state **Disabled**). Nothing merges, auto-merge included.
- You review the PR yourself and add `review-override` to let it merge. The PR ends as
  `ai-review: overridden`.
- Agents stop at that point and notify you (SC-9). They resume when you have added the label, or
  after you turn the review back on and push.

**Do not disable the workflow in the Actions tab.** The required `code-review` check would then
never report. A missing check counts as failing and the ruleset has no bypass, so not even you
could merge. Use `AUTO_REVIEW` instead.

## Setup

One-time steps, done by the owner:

1. **Token:** create a token for your personal Claude subscription and save it as the repository
   secret `CLAUDE_CODE_OAUTH_TOKEN` (Settings → Secrets and variables → Actions → Secrets). Reviews
   then use your subscription limits, shared with your own sessions, at no extra cost. Without a
   computer of your own, use a GitHub Codespace:
   1. On the repository page: **Code** → **Codespaces** → **Create codespace on main**.
   2. In its terminal: `npm install -g @anthropic-ai/claude-code`, then `claude setup-token`.
   3. Open the link it prints, sign in with your **personal** Claude account, approve, and paste
      the code back into the terminal. It prints the token.
   4. Save the token as the secret, then delete the Codespace (Code → Codespaces → ⋯ → Delete).

   Repeat these steps when the token expires: reviews then show "did not finish" until the secret
   is updated.

2. **GitHub App:** the Claude GitHub App must be installed on the repository (it posts the inline
   comments).
3. **Labels:** create the five labels from [Labels](#labels), with their descriptions (Issues →
   Labels). The workflow would create a missing outcome label itself, but without a description or
   color.
4. **Required checks:** add `code-review` and `human-approval` to the `main` ruleset
   ([git.md](../tech/definitions/git.md#branch-protection)).
5. **Auto-merge:** turn on **Allow auto-merge** (Settings → General → Pull Requests). Without it,
   agents cannot turn on auto-merge and stop with SC-7
   ([git.md](../tech/definitions/git.md#auto-merge)).
6. **Agent account:** the machine user `tghcastro-bot` is a collaborator with the **Write** role,
   never Maintain or Admin. Local agent sessions sign in as it
   ([git.md](../tech/definitions/git.md#agent-identity)). Do not add it to `approvers` or
   `CODEOWNERS`, and do not turn on **Require review from Code Owners** in the `main` ruleset: PRs
   opened under your account (every cloud session) could then never merge.

## Troubleshooting

| You see                                                                   | Meaning                                                                                                                                                                                                                               | What to do                                                                                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| "Automated review did not finish (no result): waiting for human review"   | State **Failed**: the review crashed, timed out, or hit the usage limit, or the token is missing, wrong or expired. The comment shows the reviewer's reason when there is one (for example an authentication or usage-limit message). | Act on the reason: fix the token secret and re-run the job, or wait for the usage limit. Or review by hand and add `review-override`. |
| "No automated review has run on this pull request yet"                    | A label changed before the first review finished.                                                                                                                                                                                     | Wait for the review run, or push.                                                                                                     |
| `human-approval` fails again after you approved                           | A new push removed `owner-approved`.                                                                                                                                                                                                  | Review the new commits and add the label again.                                                                                       |
| "Approval labels ignored: ... is not an approver" in a check summary      | The label was added by an account not in `approvers`, for example `tghcastro-bot`.                                                                                                                                                    | Review the PR, then remove the label and add it again yourself.                                                                       |
| "Approval labels ignored: no record of who added it"                      | GitHub's event list was not available yet, or could not be read.                                                                                                                                                                      | Re-run the failed job. If it persists, remove and add the label again.                                                                |
| An `ai-review:` label disappeared                                         | The check is failing again (a new push raised a blocking finding, or the review failed).                                                                                                                                              | Read the summary comment. The label comes back when the check passes.                                                                 |
| A PR has no `ai-review:` label                                            | The check is failing, the PR is from Dependabot, or it was opened before this flow existed.                                                                                                                                           | Expected in those cases.                                                                                                              |
| "did not finish" on a PR that changes `.github/workflows/code-review.yml` | The Claude GitHub App runs only a workflow file identical to the one on `main`, so a PR that changes it is never reviewed by AI.                                                                                                      | Expected. Such a PR also needs `owner-approved`: review it yourself and add `review-override`. The new workflow applies after merge.  |
| `code-review` comments look generic on the PR that changes the reviewer   | The reviewer always runs from `main`'s copy of the skill.                                                                                                                                                                             | Expected. The new version applies after merge.                                                                                        |

## Running the review locally

In Claude Code, run `/pr-review` on your branch (or `/pr-review 57` for a PR). It prints the
findings and the same JSON the check uses. It does not post comments or change labels.
