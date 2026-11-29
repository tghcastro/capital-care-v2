#!/usr/bin/env python3
"""Release version and notes from the commit history (CAP-37).

Commits on `main` are squash merges that follow Conventional Commits (docs/tech/definitions/git.md).
The release policy is in docs/tech/definitions/ci-cd.md#releases.

  next-version [--ref REF]   Print "<bump> <version>" for the commits since the last release tag.
                             bump is major, minor, patch or none; version is empty for none.
  notes --tag TAG [--ref REF]
                             Print the Markdown release notes for TAG: the commits since the
                             previous release tag, grouped by type, and the CAP-n issues they close.
                             --ref previews notes for a tag not created yet (e.g. --ref HEAD).

Run: python3 scripts/release_notes.py next-version
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from dataclasses import dataclass, field

TAG_RE = re.compile(r"^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
SUBJECT_RE = re.compile(r"^(?P<type>[a-z]+)(?:\((?P<scope>[^)]*)\))?(?P<bang>!)?: (?P<desc>.+)$")
BREAKING_FOOTER_RE = re.compile(r"^BREAKING[ -]CHANGE: ", re.MULTILINE)
# Linear closing keywords (git.md, Task Tracker). "Refs CAP-n" links an issue without closing it.
CLOSES_RE = re.compile(r"\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+(CAP-\d+)\b", re.IGNORECASE)

BUMPS = ("none", "patch", "minor", "major")
SECTIONS = (
    ("breaking", "Breaking changes"),
    ("feat", "Features"),
    ("fix", "Fixes"),
    ("other", "Other changes"),
)
SEP = "\x1f"
END = "\x1e"


@dataclass
class Commit:
    sha: str
    subject: str
    body: str
    type: str = ""
    desc: str = ""
    breaking: bool = False
    closes: list[str] = field(default_factory=list)


def parse_commit(sha: str, subject: str, body: str) -> Commit:
    commit = Commit(sha=sha, subject=subject, body=body, desc=subject)
    match = SUBJECT_RE.match(subject)
    if match:
        commit.type = match["type"]
        commit.desc = match["desc"]
        commit.breaking = bool(match["bang"])
    commit.breaking = commit.breaking or bool(BREAKING_FOOTER_RE.search(body))
    seen: list[str] = []
    for issue in CLOSES_RE.findall(body):
        issue = issue.upper()
        if issue not in seen:
            seen.append(issue)
    commit.closes = seen
    return commit


def bump_for(commits: list[Commit]) -> str:
    """major for a breaking change, minor for a feat, patch for a fix, none otherwise."""
    level = 0
    for commit in commits:
        if commit.breaking:
            level = max(level, 3)
        elif commit.type == "feat":
            level = max(level, 2)
        elif commit.type == "fix":
            level = max(level, 1)
    return BUMPS[level]


def parse_version(tag: str) -> tuple[int, int, int] | None:
    match = TAG_RE.match(tag)
    return (int(match[1]), int(match[2]), int(match[3])) if match else None


def next_version(last: tuple[int, int, int] | None, bump: str) -> str:
    if bump == "none":
        return ""
    major, minor, patch = last or (0, 0, 0)
    if bump == "major":
        return f"{major + 1}.0.0"
    if bump == "minor":
        return f"{major}.{minor + 1}.0"
    return f"{major}.{minor}.{patch + 1}"


def render_notes(tag: str, previous: str | None, commits: list[Commit], repo_url: str) -> str:
    groups: dict[str, list[Commit]] = {key: [] for key, _ in SECTIONS}
    closed: list[str] = []
    for commit in commits:
        key = "breaking" if commit.breaking else commit.type if commit.type in ("feat", "fix") else "other"
        groups[key].append(commit)
        closed.extend(issue for issue in commit.closes if issue not in closed)

    lines = [f"## {tag}", ""]
    lines.append(f"Changes since {previous}." if previous else "First release.")
    lines.append("")
    lines.append("### Closed issues")
    lines.append("")
    if closed:
        lines.extend(f"- {issue}" for issue in sorted(closed, key=lambda i: int(i.split("-")[1])))
    else:
        lines.append("- None")
    for key, title in SECTIONS:
        if not groups[key]:
            continue
        lines += ["", f"### {title}", ""]
        lines.extend(f"- {c.subject} ({c.sha[:7]})" for c in groups[key])
    lines.append("")
    image = "ghcr.io/tghcastro/capital-care-v2"
    version = tag[1:]
    lines.append(f"Image: `{image}:{version}`")
    if previous:
        lines.append(f"Full diff: {repo_url}/compare/{previous}...{tag}")
    return "\n".join(lines) + "\n"


# --- git -----------------------------------------------------------------------------------------


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


def release_tags(ref: str) -> list[str]:
    """Release tags reachable from ref, newest version first."""
    tags = [t for t in git("tag", "--merged", ref, "--list", "v*").split() if parse_version(t)]
    return sorted(tags, key=lambda t: parse_version(t), reverse=True)


def commits_between(since: str | None, ref: str) -> list[Commit]:
    rev_range = f"{since}..{ref}" if since else ref
    out = git("log", "--no-merges", f"--format=%H{SEP}%s{SEP}%b{END}", rev_range)
    commits = []
    for record in out.split(END):
        record = record.strip("\n")
        if not record:
            continue
        sha, subject, body = record.split(SEP, 2)
        commits.append(parse_commit(sha, subject, body))
    return commits


def cmd_next_version(ref: str) -> int:
    tags = release_tags(ref)
    last = tags[0] if tags else None
    commits = commits_between(last, ref)
    bump = bump_for(commits)
    print(f"{bump} {next_version(parse_version(last) if last else None, bump)}".rstrip())
    return 0


def cmd_notes(tag: str, ref: str | None, repo_url: str) -> int:
    if not parse_version(tag):
        print(f"Error: '{tag}' is not a release tag (vMAJOR.MINOR.PATCH)", file=sys.stderr)
        return 1
    ref = ref or tag
    earlier = [t for t in release_tags(f"{ref}^{{commit}}") if t != tag]
    previous = earlier[0] if earlier else None
    sys.stdout.write(render_notes(tag, previous, commits_between(previous, ref), repo_url))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    nv = sub.add_parser("next-version")
    nv.add_argument("--ref", default="HEAD")
    notes = sub.add_parser("notes")
    notes.add_argument("--tag", required=True)
    notes.add_argument("--ref", default=None)
    notes.add_argument("--repo-url", default="https://github.com/tghcastro/capital-care-v2")
    args = parser.parse_args(argv)
    if args.command == "next-version":
        return cmd_next_version(args.ref)
    return cmd_notes(args.tag, args.ref, args.repo_url)


if __name__ == "__main__":
    sys.exit(main())
