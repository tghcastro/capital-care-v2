"""Tests for ship_trigger.py (each test builds a throwaway git repository).

Run: python3 -m unittest discover -s scripts -p 'test_*.py' -v
"""

import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import ship_trigger  # noqa: E402


def prd(status, decision="- Decision: committed by tghcastro, in Linear [CAP-23](https://x/CAP-23).", extra=""):
    lines = ["# A Feature", "", "> Read this PRD and take the bet as settled."]
    if status is not None:
        lines.append(f"> Status: {status}")
    lines += ["", "## Situation", "", decision, extra, ""]
    return "\n".join(lines)


class Repo:
    def __init__(self, path):
        self.path = path
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.email", "test@example.com")
        self.git("config", "user.name", "Test")
        self.git("config", "commit.gpgsign", "false")
        self.write("README.md", "x\n")
        self.commit("init")

    def git(self, *args):
        return subprocess.run(
            ["git", *args], cwd=self.path, capture_output=True, text=True, check=True
        ).stdout.strip()

    def write(self, rel, text):
        full = os.path.join(self.path, rel)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as handle:
            handle.write(text)
        self.git("add", rel)

    def remove(self, rel):
        self.git("rm", "-q", rel)

    def commit(self, message):
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "HEAD")


class ShipTriggerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Repo(self.tmp.name)
        self.config = os.path.join(self.tmp.name, "approvals.json")
        with open(self.config, "w", encoding="utf-8") as handle:
            json.dump({"approvers": ["tghcastro"]}, handle)
        self.cwd = os.getcwd()
        os.chdir(self.tmp.name)

    def tearDown(self):
        os.chdir(self.cwd)
        self.tmp.cleanup()

    def run_trigger(self, before, after, actor="tghcastro"):
        out, err = io.StringIO(), io.StringIO()
        argv = ["--before", before, "--after", after, "--config", self.config]
        if actor is not None:
            argv += ["--actor", actor]
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = ship_trigger.main(argv)
        return code, json.loads(out.getvalue()), err.getvalue()

    def head(self):
        return self.repo.git("rev-parse", "HEAD")

    def test_new_confirmed_prd_starts_a_run(self):
        before = self.head()
        self.repo.write(".prd/feature.md", prd("confirmed by tghcastro, 2026-11-29"))
        after = self.repo.commit("docs: add PRD")
        code, runs, err = self.run_trigger(before, after)
        self.assertEqual(code, 0)
        self.assertEqual(runs, [{"issue": "CAP-23", "prd": ".prd/feature.md", "release": False}])
        self.assertIn("a Ship run starts for CAP-23", err)

    def test_approved_by_prefix_counts(self):
        before = self.head()
        self.repo.write(".prd/feature.md", prd("Approved by tghcastro"))
        after = self.repo.commit("docs: add PRD")
        self.assertEqual(self.run_trigger(before, after)[1][0]["issue"], "CAP-23")

    def test_draft_prd_starts_nothing_and_says_why(self):
        before = self.head()
        self.repo.write(".prd/feature.md", prd("draft - parked by project owner"))
        after = self.repo.commit("docs: add draft PRD")
        code, runs, err = self.run_trigger(before, after)
        self.assertEqual((code, runs), (0, []))
        self.assertIn("::notice::.prd/feature.md: its status is not approved (draft - parked", err)

    def test_prd_without_status_line_starts_nothing(self):
        before = self.head()
        self.repo.write(".prd/feature.md", prd(None))
        after = self.repo.commit("docs: add PRD")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(runs, [])
        self.assertIn("no Status line", err)

    def test_status_change_to_confirmed_starts_a_run(self):
        self.repo.write(".prd/feature.md", prd("draft"))
        before = self.repo.commit("docs: draft PRD")
        self.repo.write(".prd/feature.md", prd("confirmed by tghcastro, 2026-11-29"))
        after = self.repo.commit("docs: confirm PRD")
        self.assertEqual(self.run_trigger(before, after)[1][0]["issue"], "CAP-23")

    def test_edit_to_an_already_approved_prd_starts_nothing(self):
        self.repo.write(".prd/feature.md", prd("confirmed by tghcastro, 2026-11-20"))
        before = self.repo.commit("docs: PRD")
        self.repo.write(".prd/feature.md", prd("confirmed by tghcastro, 2026-11-20", extra="A typo fix."))
        after = self.repo.commit("docs: fix typo")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(runs, [])
        self.assertIn("already approved before this push", err)

    def test_prd_with_no_issue_code_starts_nothing(self):
        before = self.head()
        self.repo.write(".prd/feature.md", prd("confirmed by tghcastro", decision="- Decision: committed."))
        after = self.repo.commit("docs: PRD")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(runs, [])
        self.assertIn("names no Linear issue (CAP-n)", err)

    def test_several_codes_use_the_decision_line(self):
        before = self.head()
        text = prd("confirmed by tghcastro", extra="Related to CAP-7 and CAP-9.")
        self.repo.write(".prd/feature.md", text)
        after = self.repo.commit("docs: PRD")
        self.assertEqual(self.run_trigger(before, after)[1][0]["issue"], "CAP-23")

    def test_several_codes_without_a_clear_decision_line_start_nothing(self):
        before = self.head()
        text = prd("confirmed by tghcastro", decision="- Decision: CAP-1 and CAP-2.")
        self.repo.write(".prd/feature.md", text)
        after = self.repo.commit("docs: PRD")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(runs, [])
        self.assertIn("names several issues (CAP-1, CAP-2)", err)

    def test_deleted_prd_starts_nothing(self):
        self.repo.write(".prd/feature.md", prd("draft"))
        before = self.repo.commit("docs: PRD")
        self.repo.remove(".prd/feature.md")
        after = self.repo.commit("docs: remove PRD")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(runs, [])
        self.assertIn("it was deleted", err)

    def test_file_outside_the_prd_pattern_starts_nothing(self):
        before = self.head()
        self.repo.write(".prd/notes/feature.md", prd("confirmed by tghcastro"))
        after = self.repo.commit("docs: nested")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(runs, [])
        self.assertIn("not a PRD file", err)

    def test_two_approved_prds_in_one_push_give_two_runs(self):
        before = self.head()
        self.repo.write(".prd/a.md", prd("confirmed by tghcastro"))
        self.repo.write(
            ".prd/b.md", prd("confirmed by tghcastro", decision="- Decision: in Linear CAP-24.")
        )
        after = self.repo.commit("docs: two PRDs")
        _, runs, _ = self.run_trigger(before, after)
        self.assertEqual([r["issue"] for r in runs], ["CAP-23", "CAP-24"])

    def test_same_issue_twice_gives_one_run(self):
        before = self.head()
        self.repo.write(".prd/a.md", prd("confirmed by tghcastro"))
        self.repo.write(".prd/b.md", prd("confirmed by tghcastro"))
        after = self.repo.commit("docs: two PRDs, one issue")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(len(runs), 1)
        self.assertIn("already starts from this push", err)

    def test_push_by_a_non_approver_starts_nothing(self):
        before = self.head()
        self.repo.write(".prd/feature.md", prd("confirmed by tghcastro"))
        after = self.repo.commit("docs: PRD")
        _, runs, err = self.run_trigger(before, after, actor="tghcastro-bot")
        self.assertEqual(runs, [])
        self.assertIn("tghcastro-bot pushed this change and is not an approver", err)

    def test_unknown_before_falls_back_to_the_parent(self):
        self.repo.write(".prd/feature.md", prd("confirmed by tghcastro"))
        after = self.repo.commit("docs: PRD")
        _, runs, _ = self.run_trigger("0" * 40, after)
        self.assertEqual(runs[0]["issue"], "CAP-23")

    def test_push_with_no_prd_change_starts_nothing(self):
        before = self.head()
        self.repo.write("other.txt", "x")
        after = self.repo.commit("chore: other")
        _, runs, err = self.run_trigger(before, after)
        self.assertEqual(runs, [])
        self.assertIn("changed no file under .prd/", err)


class IssueOfTest(unittest.TestCase):
    def test_does_not_match_inside_longer_codes(self):
        self.assertEqual(ship_trigger.issue_of("XCAP-1 CAP-12, again CAP-12."), ("CAP-12", None))


if __name__ == "__main__":
    unittest.main()
