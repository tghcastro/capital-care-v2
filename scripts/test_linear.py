"""Tests for linear.py (no network: the HTTP call is replaced by a fake).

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
sys.path.insert(0, HERE)

import linear  # noqa: E402

KEY = "lin_api_secret_value"


class FakeLinear:
    """Answers GraphQL calls from a list of replies and records each request."""

    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls = []

    def __call__(self, url, headers, payload):
        self.calls.append((url, headers, payload))
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply


def run(argv, post, env=None):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = linear.main(argv, env={"LINEAR_API_KEY": KEY} if env is None else env, post=post)
    return code, out.getvalue(), err.getvalue()


ISSUE = {
    "data": {
        "issue": {
            "id": "uuid-41",
            "identifier": "CAP-41",
            "title": "Orchestrator skill",
            "url": "https://linear.app/x/issue/CAP-41",
            "description": "Body\n\n+++ Agent notes\n\nRelease: yes\n\n+++",
            "labels": {"nodes": [{"name": "Feature"}, {"name": "Platform"}]},
            "comments": {
                "nodes": [
                    {"createdAt": "2026-11-29T10:00:00Z", "body": "second", "user": {"name": "Owner"}},
                    {"createdAt": "2026-11-28T10:00:00Z", "body": "first", "user": None},
                ]
            },
        }
    }
}


class Get(unittest.TestCase):
    def test_prints_issue_with_comments_oldest_first(self):
        fake = FakeLinear(ISSUE)
        code, out, _ = run(["get", "CAP-41"], fake)
        self.assertEqual(code, 0)
        issue = json.loads(out)
        self.assertEqual(issue["identifier"], "CAP-41")
        self.assertEqual(issue["labels"], ["Feature", "Platform"])
        self.assertEqual([c["body"] for c in issue["comments"]], ["first", "second"])
        self.assertEqual(issue["comments"][0]["author"], "unknown")
        self.assertIn("Release: yes", issue["description"])

    def test_sends_the_key_as_authorization_and_the_code_as_variable(self):
        fake = FakeLinear(ISSUE)
        run(["get", "CAP-41"], fake)
        url, headers, payload = fake.calls[0]
        self.assertEqual(url, linear.API_URL)
        self.assertEqual(headers["Authorization"], KEY)
        self.assertEqual(payload["variables"], {"id": "CAP-41"})

    def test_issue_not_found_exits_1(self):
        code, out, err = run(["get", "CAP-999"], FakeLinear({"data": {"issue": None}}))
        self.assertEqual(code, 1)
        self.assertEqual(out, "")
        self.assertIn("CAP-999 not found", err)

    def test_api_errors_exit_1_without_leaking_the_key(self):
        reply = {"errors": [{"message": "Authentication required"}]}
        code, _, err = run(["get", "CAP-41"], FakeLinear(reply))
        self.assertEqual(code, 1)
        self.assertIn("Authentication required", err)
        self.assertNotIn(KEY, err)

    def test_network_failure_exits_1(self):
        code, _, err = run(["get", "CAP-41"], FakeLinear(linear.LinearError("cannot reach the Linear API: x")))
        self.assertEqual(code, 1)
        self.assertIn("cannot reach", err)


class Comment(unittest.TestCase):
    def body_file(self, text):
        f = tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8")
        f.write(text)
        f.close()
        self.addCleanup(os.unlink, f.name)
        return f.name

    def test_posts_body_on_the_issue_id_and_prints_url(self):
        fake = FakeLinear(
            {"data": {"issue": {"id": "uuid-41"}}},
            {"data": {"commentCreate": {"success": True, "comment": {"url": "https://linear.app/c/1"}}}},
        )
        code, out, _ = run(["comment", "CAP-41", "--body-file", self.body_file("Agent stopped on CAP-41\n")], fake)
        self.assertEqual(code, 0)
        self.assertEqual(out.strip(), "https://linear.app/c/1")
        variables = fake.calls[1][2]["variables"]
        self.assertEqual(variables, {"issueId": "uuid-41", "body": "Agent stopped on CAP-41\n"})

    def test_not_created_exits_1(self):
        fake = FakeLinear({"data": {"issue": {"id": "uuid-41"}}}, {"data": {"commentCreate": {"success": False}}})
        code, _, err = run(["comment", "CAP-41", "--body-file", self.body_file("x")], fake)
        self.assertEqual(code, 1)
        self.assertIn("did not create", err)

    def test_empty_body_exits_2_without_calling_linear(self):
        fake = FakeLinear()
        code, _, err = run(["comment", "CAP-41", "--body-file", self.body_file("  \n")], fake)
        self.assertEqual(code, 2)
        self.assertEqual(fake.calls, [])
        self.assertIn("empty", err)

    def test_missing_body_file_exits_2(self):
        code, _, err = run(["comment", "CAP-41", "--body-file", "/nonexistent/x.md"], FakeLinear())
        self.assertEqual(code, 2)
        self.assertIn("cannot read", err)


class Usage(unittest.TestCase):
    def test_missing_key_exits_2(self):
        fake = FakeLinear()
        code, _, err = run(["get", "CAP-41"], fake, env={})
        self.assertEqual(code, 2)
        self.assertEqual(fake.calls, [])
        self.assertIn("LINEAR_API_KEY", err)

    def test_bad_issue_code_exits_2(self):
        for bad in ["cap-41", "CAP-0", "41", "CAP-41; rm -rf /"]:
            with self.subTest(bad=bad):
                code, _, err = run(["get", bad], FakeLinear())
                self.assertEqual(code, 2)
                self.assertIn("not an issue code", err)


if __name__ == "__main__":
    unittest.main()
