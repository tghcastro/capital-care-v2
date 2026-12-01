# Ship: From an Approved PRD to a Merged Pull Request

How the agent builds a feature by itself after you approve its PRD: who does what, as which GitHub
account, the one-time setup, how to start and resume a run, and what to do when it stops. Written
for the owner.

Decision: [ADR-010](../adr/010-run-the-ship-agent-in-github-actions.md). The skill:
[`.claude/skills/ship/SKILL.md`](../../.claude/skills/ship/SKILL.md). The workflow:
[`.github/workflows/ship.yml`](../../.github/workflows/ship.yml), started after a PRD merge by
[`.github/workflows/ship-trigger.yml`](../../.github/workflows/ship-trigger.yml). The policies it applies:
[workflow.md](../workflow.md#approval-policy).

## The flow

| # | Step | Who | Where, as which account |
|---|---|---|---|
| 1 | Create the Linear issue `CAP-n` | You | Linear |
| 2 | Write the PRD with `tlc-prd`; the session opens a PR with only the PRD | You and the agent | A Claude Code session (web or local); the PR is authored by you (web) or the bot (local) |
| 3 | Review the PRD and confirm it (its `Status:` line says `confirmed by tghcastro, <date>`) | You | The PRD pull request |
| 4 | Merge the PRD pull request. The merge is the approval: it starts the Ship run, and the issue gets a `Ship run started` comment with the run link | You | GitHub, `tghcastro` |
| 5 | Want a release after the merge? Add `Release: yes` to the issue's Agent notes before you merge | You | Linear |
| 6 | Plan (approved by the agent under AP-1, or a stop for you), checks, build, independent verification, push, open the PR, turn on auto-merge | The agent | A GitHub Actions runner, `tghcastro-bot` |
| 7 | CI, `spec-gates`, `code-review`, `human-approval` on the PR; the agent fixes red checks and review findings | GitHub and the agent | Workflows; fixes pushed as `tghcastro-bot` |
| 8 | Merge when every required check is green | GitHub auto-merge | — |
| 9 | Release tag, only if you asked (`Release: yes` in the issue's Agent notes, or the **release** box of a manual run) | The agent | `tghcastro-bot` |
| 10 | Run summary on the Linear issue | The agent | Linear, shown as you (your API key) |
| 11 | Deploy (`PRD_IMAGE_TAG` on the production host) | You | Production host |

Your part after step 4: answer a stop, add `owner-approved` when a PR makes a protected change, and
deploy.

## When the run stops

The agent stops on any [stop condition](../workflow.md#stop-conditions-and-owner-notification)
(an open question, a one-way door, a check still red after its fix attempts, the time limit, a gate
waiting for you, ...). It then:

1. comments on the Linear issue: `Agent stopped on CAP-n`, why, the one decision or action needed,
   the state of the branch, the limits used, and a link to the run. Linear's Slack integration
   forwards it to `#capital-care`;
2. pushes what it finished to the issue's branch and ends the run.

If the run ends without a summary or a stop (it hit the 110-minute ceiling or crashed), the
workflow's last step posts the stop comment for it.

**To resume:** reply on the Linear issue (your comment is the answer the next run reads), then start
the run again by hand: **Actions → Ship → Run workflow**, type `CAP-n`, tick **release** if you want
a release after the merge. It continues from the branch, the files and the open
pull request. For a stop that waits on a gate (SC-9), adding `owner-approved` is enough: the PR is
already set to auto-merge, so you do not need a new run unless you asked for a release.

## Setup

Once, by you. Nothing here is done by the agent.

1. **The bot's token.** On GitHub, signed in as `tghcastro-bot`: Settings → Developer settings →
   Personal access tokens → Fine-grained tokens. Resource owner `tghcastro`; repository access
   **Only select repositories** → `capital-care-v2`. Repository permissions:

   | Permission | Access | For |
   |---|---|---|
   | Contents | Read and write | push branches and the release tag |
   | Pull requests | Read and write | open the PR, turn on auto-merge, update the branch |
   | Actions | Read-only | watch CI runs |
   | Commit statuses | Read-only | read the PR checks |
   | Metadata | Read-only | required by GitHub |

   Leave everything else at **No access**, Workflows and Administration included: the agent never
   changes CI. If the token you already made has other permissions, edit it to match.
2. **Save it as a repository secret.** Signed in as `tghcastro`: repository Settings → Secrets and
   variables → Actions → New repository secret. Name `AGENT_GITHUB_TOKEN`, value the token.
3. **Linear API key.** In Linear: Settings → Account → Security & access → Personal API keys → New
   key (free on every plan). Save it as the repository secret `LINEAR_API_KEY`.
4. **Check Linear's Slack integration** posts the issue comments of the `capital-care` team to
   `#capital-care` (stops reach Slack only that way).
5. `CLAUDE_CODE_OAUTH_TOKEN` already exists (used by `code-review`); nothing to do.

The workflow's first step fails, naming the missing secret, until all three are saved.

## Limits of the run

- **Time:** the policy default is 1 hour (`wall_time`). GitHub stops the Claude Code step at 110
  minutes whatever the limit says, so raising `wall_time` above that needs a workflow change.
- **Cost:** the run cannot read its own cost while it runs. The run's step summary shows the total
  cost Claude Code reported, and the stop comments say `not measured`.
- **One run at a time:** a second run waits for the first to finish. GitHub keeps only one waiting
  run: if a third arrives while one waits, the waiting one is cancelled. Start it again by hand.
- **Who can start it:** only a login listed in `approvers` in
  [`.github/human-approval.json`](../../.github/human-approval.json): the one who merges the PRD, or
  who starts the run by hand. The run started after a merge is started by `github-actions[bot]`;
  it checks the merger it was given instead, and trusts that login only from `github-actions[bot]`.
  Typing a login in **merged_by** on a manual run changes nothing: the person who starts it must be
  an approver.

## What starts a run on a merge

A push to `main` that touches `.prd/` runs the **Ship trigger** workflow
([`scripts/ship_trigger.py`](../../scripts/ship_trigger.py)), in a run titled
`Find approved PRDs (push by <login>)`. For each PRD file the push added or
changed, a run starts only when:

1. its `> Status:` line starts with `confirmed by` or `Approved by`;
2. this push made it approved (a new file, or a Status line that was not approved before). Fixing a
   typo in an approved PRD starts nothing;
3. it names one issue: the only `CAP-n` in the file, else the only one on its `- Decision:` line.

Anything else starts nothing. **When a merge starts no Ship run, look in Actions → Ship trigger:**
its log says why for each file. The agent checks the PRD status again when it starts.

The agent cannot run in Ship trigger: the Claude Code action does not accept a `push` event
(CAP-44). Ship trigger starts the Ship workflow by `workflow_dispatch`, once for the whole push,
with the approved issue codes, their PRD paths and the login that merged (`issue`, `prd` and
`merged_by` inputs), and its summary names the run. That Ship run is titled
`Ship CAP-n (merged by <login>)` and its actor is `github-actions[bot]`. The Claude Code action
refuses bot actors by default, so Ship allows that one bot (`allowed_bots`). Two PRDs approved by
one push are two jobs of that one run, and they run one after the other.

Every run under Actions → Ship is an agent run: `Ship CAP-n (merged by <login>)` after a merge,
`Ship CAP-n (started by <login>)` when started by hand. The logins come from the run, not from the
workflow file.

On a manual run, leave **prd** and **merged_by** empty.
