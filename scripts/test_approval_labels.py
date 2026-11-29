"""Tests for approval_labels.py, and for CODEOWNERS staying in sync with human-approval.json.

Run: python3 -m unittest discover -s scripts -p 'test_*.py' -v
"""

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import approval_labels as al  # noqa: E402

OWNER = "tghcastro"
BOT = "tghcastro-bot"


def ev(event, label, actor):
    return f"{event}\t{label}\t{actor}\n"


class TrustedLabels(unittest.TestCase):
    def check(self, labels, lines, approvers=frozenset({OWNER})):
        return al.trusted_labels(labels, lines, set(approvers))

    def test_owner_label_counts(self):
        kept, dropped = self.check(["owner-approved"], [ev("labeled", "owner-approved", OWNER)])
        self.assertEqual(kept, ["owner-approved"])
        self.assertEqual(dropped, [])

    def test_bot_label_does_not_count(self):
        kept, dropped = self.check(["owner-approved", "review-override"], [
            ev("labeled", "owner-approved", BOT),
            ev("labeled", "review-override", BOT),
        ])
        self.assertEqual(kept, [])
        self.assertEqual([d[0] for d in dropped], ["owner-approved", "review-override"])
        self.assertIn(BOT, dropped[0][1])

    def test_last_adder_wins(self):
        lines = [
            ev("labeled", "owner-approved", OWNER),
            ev("unlabeled", "owner-approved", BOT),
            ev("labeled", "owner-approved", BOT),
        ]
        self.assertEqual(self.check(["owner-approved"], lines)[0], [])
        lines.extend([ev("unlabeled", "owner-approved", OWNER), ev("labeled", "owner-approved", OWNER)])
        self.assertEqual(self.check(["owner-approved"], lines)[0], ["owner-approved"])

    def test_no_record_does_not_count(self):
        kept, dropped = self.check(["review-override"], [])
        self.assertEqual(kept, [])
        self.assertEqual(dropped, [("review-override", "no record of who added it")])

    def test_removed_label_has_no_adder(self):
        lines = [ev("labeled", "owner-approved", OWNER), ev("unlabeled", "owner-approved", "github-actions[bot]")]
        self.assertEqual(self.check(["owner-approved"], lines)[0], [])

    def test_other_labels_pass_through(self):
        kept, dropped = self.check(["ai-review: clean", "docs"], [ev("labeled", "docs", BOT)])
        self.assertEqual(kept, ["ai-review: clean", "docs"])
        self.assertEqual(dropped, [])

    def test_login_case_is_ignored(self):
        self.assertEqual(self.check(["owner-approved"], [ev("labeled", "owner-approved", "TGHCastro")])[0], ["owner-approved"])

    def test_no_approvers_fails_closed(self):
        lines = [ev("labeled", "owner-approved", OWNER)]
        self.assertEqual(self.check(["owner-approved"], lines, approvers=set())[0], [])

    def test_malformed_lines_are_skipped(self):
        lines = ["garbage\n", "labeled\towner-approved\n", ev("labeled", "owner-approved", OWNER)]
        self.assertEqual(self.check(["owner-approved"], lines)[0], ["owner-approved"])


class LoadApprovers(unittest.TestCase):
    def write(self, content):
        fd, path = tempfile.mkstemp(suffix=".json")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(content)
        self.addCleanup(os.remove, path)
        return path

    def test_reads_approvers(self):
        path = self.write(json.dumps({"approvers": [" TGHCastro ", "", 3]}))
        self.assertEqual(al.load_approvers(path), {"tghcastro"})

    def test_unusable_config_means_no_approvers(self):
        for content in ("{not json", "[]", json.dumps({"approvers": "tghcastro"}), json.dumps({})):
            with self.subTest(content=content):
                self.assertEqual(al.load_approvers(self.write(content)), set())
        self.assertEqual(al.load_approvers("/does/not/exist.json"), set())


class Main(unittest.TestCase):
    def run_main(self, labels, stdin_text, approvers):
        fd, config = tempfile.mkstemp(suffix=".json")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"approvers": approvers}, f)
        self.addCleanup(os.remove, config)
        fd, summary = tempfile.mkstemp(suffix=".md")
        os.close(fd)
        self.addCleanup(os.remove, summary)
        out, err = io.StringIO(), io.StringIO()
        old_stdin, old_env = sys.stdin, os.environ.get("GITHUB_STEP_SUMMARY")
        sys.stdin, os.environ["GITHUB_STEP_SUMMARY"] = io.StringIO(stdin_text), summary
        try:
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = al.main(["--labels", labels, "--config", config])
        finally:
            sys.stdin = old_stdin
            if old_env is None:
                del os.environ["GITHUB_STEP_SUMMARY"]
            else:
                os.environ["GITHUB_STEP_SUMMARY"] = old_env
        with open(summary, encoding="utf-8") as f:
            return code, out.getvalue(), err.getvalue(), f.read()

    def test_prints_kept_labels_and_reports_dropped(self):
        stdin = ev("labeled", "owner-approved", BOT) + ev("labeled", "review-override", OWNER)
        code, out, err, summary = self.run_main("owner-approved, review-override,docs", stdin, [OWNER])
        self.assertEqual(code, 0)
        self.assertEqual(out.strip(), "review-override,docs")
        self.assertIn("`owner-approved` does not count", err)
        self.assertIn("`owner-approved` does not count", summary)

    def test_nothing_dropped_writes_no_summary(self):
        code, out, err, summary = self.run_main("docs", "", [OWNER])
        self.assertEqual((code, out.strip(), err, summary), (0, "docs", "", ""))


def codeowners_pattern(glob):
    """The CODEOWNERS line for a human-approval.json glob (the forms that file uses)."""
    if glob.startswith("**/"):
        return glob[3:]
    if glob.endswith("/**"):
        return "/" + glob[:-2]
    return "/" + glob


class CodeownersInSync(unittest.TestCase):
    def test_every_protected_path_has_the_owner_as_code_owner(self):
        with open(os.path.join(ROOT, ".github", "human-approval.json"), encoding="utf-8") as f:
            config = json.load(f)
        with open(os.path.join(ROOT, ".github", "CODEOWNERS"), encoding="utf-8") as f:
            entries = {}
            for line in f:
                parts = line.split()
                if parts and not parts[0].startswith("#"):
                    entries[parts[0]] = parts[1:]
        approvers = config["approvers"]
        expected = {codeowners_pattern(p["glob"]) for p in config["paths"]}
        self.assertEqual(set(entries), expected)
        for pattern, owners in entries.items():
            with self.subTest(pattern=pattern):
                self.assertEqual(owners, [f"@{a}" for a in approvers])

    def test_the_agent_is_not_an_approver(self):
        with open(os.path.join(ROOT, ".github", "human-approval.json"), encoding="utf-8") as f:
            config = json.load(f)
        self.assertEqual(config["approvers"], [OWNER])


if __name__ == "__main__":
    unittest.main()
