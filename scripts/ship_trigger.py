#!/usr/bin/env python3
"""
ship_trigger.py - decide which issues a push to `main` starts the Ship workflow for (CAP-39).

The approval of a PRD is the merge of its pull request into `main`. For each `.prd/*.md` file the
push added or changed, a run starts when all of these hold:

  1. Its `> Status:` line starts with `confirmed by` or `Approved by` (the rule the `ship` skill
     applies, .claude/skills/ship/SKILL.md).
  2. The push approved it: the file is new, or its Status line was not approved before the push.
     Later edits to an approved PRD start nothing.
  3. It names one Linear issue: the only `CAP-n` code in the file, else the only one on its
     `- Decision:` line.

Every file that starts nothing is logged with the reason, as a GitHub Actions notice.

Usage:
  python3 scripts/ship_trigger.py --before <sha> --after <sha> [--actor <login>] \
      [--config .github/human-approval.json]

  With --actor, a push made by a login not in `approvers` of the config starts nothing.

Prints a JSON list on stdout, one entry per run to start, e.g.
  [{"issue": "CAP-23", "prd": ".prd/do-not-expose-internal-error-details.md", "release": false}]
The release box of a manual run does not exist here; the skill still reads `Release: yes` from the
issue's Agent notes.

Exit codes: 0 done (the list may be empty); 1 git failed. Standard library only.
"""

import argparse
import json
import re
import subprocess
import sys

PRD_PATH_RE = re.compile(r"^\.prd/[A-Za-z0-9._-]+\.md$")
STATUS_RE = re.compile(r"^>?\s*Status:\s*(?P<status>.*?)\s*$", re.MULTILINE)
APPROVED_PREFIXES = ("confirmed by", "Approved by")
ISSUE_RE = re.compile(r"(?<![A-Za-z0-9-])CAP-[1-9][0-9]*(?![0-9])")
DECISION_RE = re.compile(r"^\s*[-*]\s*Decision:(?P<line>.*)$", re.MULTILINE)
ZERO_SHA_RE = re.compile(r"^0+$")


class GitError(Exception):
    pass


def git(*args):
    result = subprocess.run(["git", *args], capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise GitError(f"git {' '.join(args)}: {result.stderr.strip()}")
    return result.stdout


def commit_exists(sha):
    if not sha or ZERO_SHA_RE.match(sha):
        return False
    result = subprocess.run(
        ["git", "cat-file", "-e", f"{sha}^{{commit}}"], capture_output=True, check=False
    )
    return result.returncode == 0


def notice(message):
    print(f"::notice::{message}", file=sys.stderr)


def status_of(text):
    """The value of the PRD's Status line, or None when it has none."""
    match = STATUS_RE.search(text or "")
    return match.group("status") if match else None


def is_approved(status):
    return status is not None and status.startswith(APPROVED_PREFIXES)


def issue_of(text):
    """(issue code, None) or (None, reason)."""
    codes = sorted(set(ISSUE_RE.findall(text)))
    if len(codes) == 1:
        return codes[0], None
    if not codes:
        return None, "it names no Linear issue (CAP-n)"
    decision = DECISION_RE.search(text)
    if decision:
        on_line = sorted(set(ISSUE_RE.findall(decision.group("line"))))
        if len(on_line) == 1:
            return on_line[0], None
    return None, (
        f"it names several issues ({', '.join(codes)}) and its Decision line does not name exactly one"
    )


def decide(path, old_text, new_text):
    """(entry, None) when the change starts a run, else (None, reason)."""
    if new_text is None:
        return None, "it was deleted"
    status = status_of(new_text)
    if not is_approved(status):
        shown = status if status is not None else "no Status line"
        return None, f"its status is not approved ({shown})"
    if old_text is not None and is_approved(status_of(old_text)):
        return None, "it was already approved before this push; edits to an approved PRD start nothing"
    issue, reason = issue_of(new_text)
    if issue is None:
        return None, reason
    return {"issue": issue, "prd": path, "release": False}, None


def changed_prds(before, after):
    """(path, status letter) for every .prd/*.md file the push touched."""
    base = before if commit_exists(before) else None
    if base is None:
        parents = git("rev-list", "--parents", "-n", "1", after).split()
        base = parents[1] if len(parents) > 1 else None
    if base is None:
        args = ["show", "--name-status", "--no-renames", "--format=", after, "--", ".prd"]
    else:
        args = ["diff", "--name-status", "--no-renames", base, after, "--", ".prd"]
    entries = []
    for line in git(*args).splitlines():
        if not line.strip():
            continue
        letter, path = line.split("\t", 1)
        entries.append((base, path, letter[0]))
    return entries


def read_blob(sha, path):
    if sha is None:
        return None
    result = subprocess.run(
        ["git", "show", f"{sha}:{path}"], capture_output=True, text=True, check=False
    )
    return result.stdout if result.returncode == 0 else None


def is_approver(actor, config_path):
    with open(config_path, encoding="utf-8") as handle:
        approvers = json.load(handle).get("approvers", [])
    return actor.lower() in (a.lower() for a in approvers)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--before", required=True)
    parser.add_argument("--after", required=True)
    parser.add_argument("--actor")
    parser.add_argument("--config", default=".github/human-approval.json")
    args = parser.parse_args(argv)

    if args.actor is not None and not is_approver(args.actor, args.config):
        notice(f"{args.actor} pushed this change and is not an approver in {args.config}: no run starts.")
        print("[]")
        return 0

    try:
        changes = changed_prds(args.before, args.after)
    except GitError as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1

    runs, seen = [], set()
    for base, path, letter in changes:
        if not PRD_PATH_RE.match(path):
            notice(f"{path}: not a PRD file (.prd/<slug>.md); no run starts.")
            continue
        old_text = None if letter == "A" else read_blob(base, path)
        new_text = None if letter == "D" else read_blob(args.after, path)
        entry, reason = decide(path, old_text, new_text)
        if entry is None:
            notice(f"{path}: {reason}; no run starts.")
            continue
        if entry["issue"] in seen:
            notice(f"{path}: a run for {entry['issue']} already starts from this push.")
            continue
        seen.add(entry["issue"])
        notice(f"{path}: approved by this push; a Ship run starts for {entry['issue']}.")
        runs.append(entry)

    if not changes:
        notice("This push changed no file under .prd/; no run starts.")
    print(json.dumps(runs))
    return 0


if __name__ == "__main__":
    sys.exit(main())
