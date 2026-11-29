"""Tests for release_notes.py.

Pure functions are tested directly; the git commands run against a throwaway repository.
Run: python3 -m unittest discover -s scripts -p 'test_*.py' -v
"""

import contextlib
import io
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import release_notes as rn  # noqa: E402


def c(subject, body=""):
    return rn.parse_commit("a" * 40, subject, body)


class ParseCommitTest(unittest.TestCase):
    def test_type_scope_and_description(self):
        commit = c("feat(ledger): add budgets (#60)")
        self.assertEqual((commit.type, commit.desc, commit.breaking), ("feat", "add budgets (#60)", False))

    def test_breaking_from_bang(self):
        self.assertTrue(c("feat(ledger)!: categories as a tree").breaking)

    def test_breaking_from_footer(self):
        self.assertTrue(c("refactor: rename table", "BREAKING CHANGE: the table is renamed").breaking)

    def test_non_conventional_subject_has_no_type(self):
        self.assertEqual(c("Merge something").type, "")

    def test_closed_issues_use_closing_keywords_only(self):
        body = "## Issue\n\nCloses CAP-24\n\nRefs CAP-35\nRefs: CAP-36\nfixes cap-7\nResolves CAP-24"
        self.assertEqual(c("feat: x", body).closes, ["CAP-24", "CAP-7"])


class BumpTest(unittest.TestCase):
    def test_levels(self):
        self.assertEqual(rn.bump_for([]), "none")
        self.assertEqual(rn.bump_for([c("chore: a"), c("docs: b"), c("test: c"), c("refactor: d")]), "none")
        self.assertEqual(rn.bump_for([c("chore: a"), c("fix: b")]), "patch")
        self.assertEqual(rn.bump_for([c("fix: b"), c("feat: c")]), "minor")
        self.assertEqual(rn.bump_for([c("feat: c"), c("chore!: drop node 22")]), "major")

    def test_next_version(self):
        self.assertEqual(rn.next_version((0, 2, 0), "patch"), "0.2.1")
        self.assertEqual(rn.next_version((0, 2, 3), "minor"), "0.3.0")
        self.assertEqual(rn.next_version((0, 2, 3), "major"), "1.0.0")
        self.assertEqual(rn.next_version((1, 2, 3), "none"), "")
        self.assertEqual(rn.next_version(None, "minor"), "0.1.0")

    def test_parse_version(self):
        self.assertEqual(rn.parse_version("v1.20.3"), (1, 20, 3))
        for tag in ("1.2.3", "v1.2", "v01.2.3", "v1.2.3-rc1", "latest"):
            self.assertIsNone(rn.parse_version(tag), tag)


class RenderNotesTest(unittest.TestCase):
    def test_sections_and_closed_issues(self):
        commits = [
            c("feat(ledger)!: categories as a tree (#46)", "Closes CAP-8"),
            c("feat(web): add budgets page (#61)", "Closes CAP-12"),
            c("fix(api): reject empty names (#62)", "Closes CAP-9\nRefs CAP-12"),
            c("chore(deps): bump x (#63)"),
        ]
        notes = rn.render_notes("v1.0.0", "v0.2.0", commits, "https://example.test/repo")
        self.assertIn("### Closed issues\n\n- CAP-8\n- CAP-9\n- CAP-12\n", notes)
        self.assertIn("### Breaking changes\n\n- feat(ledger)!: categories as a tree (#46) (aaaaaaa)\n", notes)
        self.assertIn("### Features\n\n- feat(web): add budgets page (#61) (aaaaaaa)\n", notes)
        self.assertIn("### Fixes\n\n- fix(api): reject empty names (#62) (aaaaaaa)\n", notes)
        self.assertIn("### Other changes\n\n- chore(deps): bump x (#63) (aaaaaaa)\n", notes)
        self.assertIn("Image: `ghcr.io/tghcastro/capital-care-v2:1.0.0`", notes)
        self.assertIn("Full diff: https://example.test/repo/compare/v0.2.0...v1.0.0", notes)

    def test_no_closed_issue_and_first_release(self):
        notes = rn.render_notes("v0.1.0", None, [c("chore: init")], "https://example.test/repo")
        self.assertIn("First release.", notes)
        self.assertIn("### Closed issues\n\n- None\n", notes)
        self.assertNotIn("### Features", notes)
        self.assertNotIn("Full diff", notes)


class GitTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.cwd = os.getcwd()
        os.chdir(self.dir)
        self.run_git("init", "-q", "-b", "main")
        self.run_git("config", "user.email", "test@example.test")
        self.run_git("config", "user.name", "Test")
        self.run_git("config", "commit.gpgsign", "false")
        self.run_git("config", "tag.gpgsign", "false")

    def tearDown(self):
        os.chdir(self.cwd)
        shutil.rmtree(self.dir)

    def run_git(self, *args):
        subprocess.run(["git", *args], check=True, capture_output=True)

    def commit(self, message):
        self.run_git("commit", "-q", "--allow-empty", "-m", message)

    def output(self, *argv):
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            code = rn.main(list(argv))
        return code, buffer.getvalue()

    def test_next_version_since_the_newest_release_tag(self):
        self.commit("feat: first")
        self.run_git("tag", "-a", "v0.1.0", "-m", "Release v0.1.0")
        self.commit("feat: second")
        self.run_git("tag", "-a", "v0.2.0", "-m", "Release v0.2.0")
        self.run_git("tag", "not-a-release")
        self.commit("fix: third\n\nCloses CAP-3")
        self.assertEqual(self.output("next-version"), (0, "patch 0.2.1\n"))

    def test_next_version_with_nothing_to_release(self):
        self.commit("feat: first")
        self.run_git("tag", "-a", "v0.1.0", "-m", "Release v0.1.0")
        self.commit("docs: readme")
        self.assertEqual(self.output("next-version"), (0, "none\n"))

    def test_next_version_without_any_tag(self):
        self.commit("feat: first")
        self.assertEqual(self.output("next-version"), (0, "minor 0.1.0\n"))

    def test_notes_cover_only_the_commits_since_the_previous_tag(self):
        self.commit("feat: old\n\nCloses CAP-1")
        self.run_git("tag", "-a", "v0.1.0", "-m", "Release v0.1.0")
        self.commit("feat: new\n\nCloses CAP-2")
        self.commit("fix: newer\n\nFixes CAP-3")
        self.run_git("tag", "-a", "v0.2.0", "-m", "Release v0.2.0")
        self.commit("feat: unreleased\n\nCloses CAP-4")

        code, notes = self.output("notes", "--tag", "v0.2.0")

        self.assertEqual(code, 0)
        self.assertIn("Changes since v0.1.0.", notes)
        self.assertIn("### Closed issues\n\n- CAP-2\n- CAP-3\n", notes)
        self.assertNotIn("old", notes)
        self.assertNotIn("unreleased", notes)

    def test_notes_preview_for_a_tag_not_created_yet(self):
        self.commit("feat: old")
        self.run_git("tag", "-a", "v0.1.0", "-m", "Release v0.1.0")
        self.commit("fix: new\n\nCloses CAP-5")

        code, notes = self.output("notes", "--tag", "v0.1.1", "--ref", "HEAD")

        self.assertEqual(code, 0)
        self.assertIn("## v0.1.1\n\nChanges since v0.1.0.", notes)
        self.assertIn("- CAP-5", notes)
        self.assertNotIn("old", notes)

    def test_notes_reject_a_non_release_tag(self):
        self.commit("feat: first")
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(self.output("notes", "--tag", "latest")[0], 1)


if __name__ == "__main__":
    unittest.main()
