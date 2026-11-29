#!/usr/bin/env python3
"""
approval_labels.py - an approval label counts only when an approver added it (CI jobs
`human-approval` and `code-review`).

The gate labels `owner-approved` and `review-override` clear a check. GitHub lets anyone with write
access add a label, including the agent's own account (`tghcastro-bot`). This script reads who added
each label from the PR's issue events and drops a gate label unless its most recent `labeled` event
was made by a login listed under `approvers` in `.github/human-approval.json`. Other labels pass
through unchanged.

Fails closed: with no events (the API call failed), no config or no approvers, every gate label on
the PR is dropped and the check waits for the owner.

Usage (events are TSV lines `event<TAB>label<TAB>actor`, oldest first, as the issue events API
returns them):

  gh api --paginate "repos/$REPO/issues/$PR/events" \
    --jq '.[] | select(.event == "labeled" or .event == "unlabeled") | [.event, .label.name, .actor.login] | @tsv' \
    | python3 scripts/approval_labels.py --labels "$LABELS" --config .github/human-approval.json

Prints the PR's labels, comma-separated, without the gate labels that do not count. Writes the
reason for each dropped label to stderr and, when GITHUB_STEP_SUMMARY is set, to the step summary.
Standard library only. Exit code 0, also when a label is dropped.
"""

import argparse
import json
import os
import sys

GATE_LABELS = ("owner-approved", "review-override")


def load_approvers(path):
    """Lowercased logins allowed to add a gate label, or an empty set when the config is unusable."""
    try:
        with open(path, encoding="utf-8") as f:
            config = json.load(f)
    except (OSError, ValueError):
        return set()
    approvers = config.get("approvers") if isinstance(config, dict) else None
    if not isinstance(approvers, list):
        return set()
    return {a.strip().lower() for a in approvers if isinstance(a, str) and a.strip()}


def last_adders(lines):
    """For each label still added after replaying the events, the login that added it last."""
    adders = {}
    for line in lines:
        parts = line.rstrip("\n").split("\t")
        if len(parts) != 3:
            continue
        event, label, actor = parts
        if event == "labeled":
            adders[label] = actor
        elif event == "unlabeled":
            adders.pop(label, None)
    return adders


def trusted_labels(labels, lines, approvers):
    """(labels to keep, [(dropped label, reason)])."""
    adders = last_adders(lines)
    kept, dropped = [], []
    for label in labels:
        if label not in GATE_LABELS:
            kept.append(label)
            continue
        actor = adders.get(label)
        if actor is not None and actor.lower() in approvers:
            kept.append(label)
        elif actor is None:
            dropped.append((label, "no record of who added it"))
        else:
            dropped.append((label, f"added by {actor}, who is not an approver"))
    return kept, dropped


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--labels", default="", help="the PR's current labels, comma-separated")
    parser.add_argument("--config", required=True, help="path to human-approval.json (the base branch's copy)")
    args = parser.parse_args(argv)

    labels = [l.strip() for l in args.labels.split(",") if l.strip()]
    approvers = load_approvers(args.config)
    kept, dropped = trusted_labels(labels, sys.stdin, approvers)

    if dropped:
        notes = [f"- `{label}` does not count: {reason}." for label, reason in dropped]
        if not approvers:
            notes.append("- No approvers are configured in human-approval.json.")
        text = "\n".join(["Approval labels ignored:", *notes, ""])
        sys.stderr.write(text)
        summary = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary:
            with open(summary, "a", encoding="utf-8") as f:
                f.write("### " + text + "\n")

    print(",".join(kept))
    return 0


if __name__ == "__main__":
    sys.exit(main())
