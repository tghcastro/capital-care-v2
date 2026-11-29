"""Tests for code_review_report.py.

Run: python3 -m unittest discover -s scripts -p 'test_*.py' -v
"""

import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import code_review_report as crr  # noqa: E402

BLOCKING = {"id": "F1", "severity": "blocking", "status": "open", "file": "apps/api/src/a.ts", "line": 3,
            "rule_ref": "docs/tech/definitions/api.md#errors", "summary": "Returns 500 for a validation error"}
SUGGESTION = {"id": "F2", "severity": "suggestion", "status": "open", "file": "apps/api/src/a.ts", "line": 9,
              "rule_ref": "", "summary": "Name could be clearer"}


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.dir)

    def path(self, name, content=None):
        p = os.path.join(self.dir, name)
        if content is not None:
            with open(p, "w", encoding="utf-8") as f:
                f.write(content if isinstance(content, str) else json.dumps(content))
        return p

    def report(self, mode, result=None, previous=None, labels="", event="opened"):
        args = ["report", "--mode", mode, "--labels", labels, "--event", event, "--head-sha", "abc1234def",
                "--body-out", self.path("body.md"), "--label-out", self.path("label.txt")]
        if result is not None:
            args += ["--output-file", self.path("out.json", result)]
        if previous is not None:
            args += ["--previous-file", self.path("prev.json", previous)]
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = crr.main(args)
        with open(self.path("body.md"), encoding="utf-8") as f:
            body = f.read()
        return code, body


def result(*findings, mode="full"):
    return {"reviewed_sha": "abc1234def", "mode": mode, "findings": list(findings), "rules_read": ["docs/tech/definitions/api.md"]}


class TestReview(Base):
    def test_no_findings_passes(self):
        code, body = self.report("review", result())
        self.assertEqual(code, 0)
        self.assertIn("No blocking findings", body)

    def test_suggestion_only_passes(self):
        code, body = self.report("review", result(SUGGESTION))
        self.assertEqual(code, 0)
        self.assertIn("Name could be clearer", body)

    def test_open_blocking_fails(self):
        code, body = self.report("review", result(BLOCKING, SUGGESTION))
        self.assertEqual(code, 1)
        self.assertIn("1 blocking finding(s) open", body)
        self.assertIn("review-override", body)

    def test_resolved_blocking_passes(self):
        self.assertEqual(self.report("review", result(dict(BLOCKING, status="resolved")))[0], 0)

    def test_override_passes(self):
        code, body = self.report("review", result(BLOCKING), labels="review-override")
        self.assertEqual(code, 0)
        self.assertIn("overridden by the owner", body)

    def test_override_does_not_count_on_synchronize(self):
        self.assertEqual(self.report("review", result(BLOCKING), labels="review-override", event="synchronize")[0], 1)

    def test_empty_output_fails(self):
        code, body = self.report("review", "")
        self.assertEqual(code, 1)
        self.assertIn("did not finish", body)

    def test_missing_output_file_fails(self):
        self.assertEqual(self.report("review")[0], 1)

    def test_malformed_output_fails(self):
        self.assertEqual(self.report("review", {"summary": "looks good"})[0], 1)

    def test_dropped_previous_blocking_is_carried_forward(self):
        previous = {"status": "reviewed", "reviewed_sha": "old", "findings": [BLOCKING]}
        code, body = self.report("review", result(SUGGESTION, mode="incremental"), previous=previous)
        self.assertEqual(code, 1)
        self.assertIn("carried over", body)

    def test_resolved_previous_blocking_passes(self):
        previous = {"status": "reviewed", "reviewed_sha": "old", "findings": [BLOCKING]}
        code, _ = self.report("review", result(dict(BLOCKING, status="resolved"), mode="incremental"), previous=previous)
        self.assertEqual(code, 0)


class TestDisabledAndLabels(Base):
    def test_disabled_waits_for_human(self):
        code, body = self.report("disabled")
        self.assertEqual(code, 1)
        self.assertIn("AUTO_REVIEW=off", body)
        self.assertIn("waiting for human review", body)

    def test_disabled_with_override_passes(self):
        code, body = self.report("disabled", labels="review-override")
        self.assertEqual(code, 0)
        self.assertIn("Reviewed by the owner", body)

    def test_labels_mode_rejudges_previous(self):
        previous = {"status": "reviewed", "reviewed_sha": "abc", "findings": [BLOCKING]}
        self.assertEqual(self.report("labels", previous=previous)[0], 1)
        self.assertEqual(self.report("labels", previous=previous, labels="review-override", event="labeled")[0], 0)

    def test_labels_mode_without_previous_fails(self):
        code, body = self.report("labels", previous={})
        self.assertEqual(code, 1)
        self.assertIn("No automated review has run", body)

    def test_dependabot_passes(self):
        self.assertEqual(self.report("dependabot")[0], 0)


class TestOutcomeLabels(Base):
    """Runs a PR through several reviews, feeding each run's state into the next like the workflow."""

    def run_review(self, mode, result=None, labels="", event="synchronize"):
        previous = getattr(self, "state", None)
        code, body = self.report(mode, result, previous=previous if previous is not None else {}, labels=labels, event=event)
        self.state = crr.extract_state(body)
        with open(self.path("label.txt"), encoding="utf-8") as f:
            return code, f.read()

    def test_clean_first_pass(self):
        self.assertEqual(self.run_review("review", result(SUGGESTION), event="opened"), (0, "ai-review: clean"))

    def test_fixed_after_blocking(self):
        self.assertEqual(self.run_review("review", result(BLOCKING), event="opened"), (1, ""))
        code, label = self.run_review("review", result(dict(BLOCKING, status="resolved"), mode="incremental"))
        self.assertEqual((code, label), (0, "ai-review: fixed"))
        self.assertEqual(self.state["history"]["rounds"], 2)
        self.assertEqual(self.state["history"]["blocking_ids"], ["F1"])

    def test_fixed_survives_a_later_clean_round(self):
        self.run_review("review", result(BLOCKING), event="opened")
        self.run_review("review", result(dict(BLOCKING, status="resolved"), mode="incremental"))
        self.assertEqual(self.run_review("review", result(dict(BLOCKING, status="resolved"), mode="incremental"))[1], "ai-review: fixed")

    def test_overridden(self):
        self.run_review("review", result(BLOCKING), event="opened")
        self.assertEqual(self.run_review("labels", labels="review-override", event="labeled"), (0, "ai-review: overridden"))

    def test_overridden_sticks_after_a_later_fix(self):
        self.run_review("review", result(BLOCKING), event="opened")
        self.run_review("labels", labels="review-override", event="labeled")
        code, label = self.run_review("review", result(dict(BLOCKING, status="resolved"), mode="incremental"))
        self.assertEqual((code, label), (0, "ai-review: overridden"))

    def test_disabled_review_with_override_is_overridden(self):
        self.assertEqual(self.run_review("disabled", event="opened"), (1, ""))
        self.assertEqual(self.run_review("disabled", labels="review-override", event="labeled"), (0, "ai-review: overridden"))

    def test_unneeded_override_label_does_not_count(self):
        # The label is on the PR, but the review passes without it: still clean.
        self.assertEqual(self.run_review("review", result(), labels="review-override", event="opened"), (0, "ai-review: clean"))

    def test_dependabot_gets_no_label(self):
        self.assertEqual(self.run_review("dependabot", event="opened"), (0, ""))

    def test_history_shown_in_comment(self):
        self.run_review("review", result(BLOCKING), event="opened")
        with open(self.path("body.md"), encoding="utf-8") as f:
            self.assertIn("Reviews run: 1. Blocking findings raised so far: 1.", f.read())


class TestFailureReason(Base):
    def run_failed(self, execution):
        exec_path = self.path("exec.json", execution)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = crr.main(["report", "--mode", "review", "--head-sha", "abc", "--body-out", self.path("body.md"),
                             "--output-file", self.path("out.json", ""), "--execution-file", exec_path])
        with open(self.path("body.md"), encoding="utf-8") as f:
            return code, f.read()

    def test_reason_from_json_array(self):
        execution = [{"type": "system", "subtype": "init"},
                     {"type": "result", "subtype": "success", "is_error": True, "result": "Invalid bearer token"}]
        code, body = self.run_failed(execution)
        self.assertEqual(code, 1)
        self.assertIn("Reason reported by the reviewer: `Invalid bearer token`", body)

    def test_reason_from_json_lines(self):
        lines = "\n".join(json.dumps(m) for m in [{"type": "system"}, {"type": "result", "result": "Usage limit reached"}])
        self.assertIn("Usage limit reached", self.run_failed(lines)[1])

    def test_token_like_text_is_redacted(self):
        execution = [{"type": "result", "result": "bad token sk-ant-oat01-SECRETSECRETSECRET"}]
        body = self.run_failed(execution)[1]
        self.assertNotIn("SECRETSECRET", body)
        self.assertIn("sk-ant-oat0***", body)

    def test_long_reason_is_shortened_to_one_line(self):
        execution = [{"type": "result", "result": "line one\n" + "x" * 1000}]
        reason = crr.failure_reason(self.path("exec.json", execution))
        self.assertLessEqual(len(reason), crr.REASON_MAX)
        self.assertNotIn("\n", reason)

    def test_no_execution_file_still_fails_without_reason(self):
        code, body = self.report("review", "")
        self.assertEqual(code, 1)
        self.assertNotIn("Reason reported", body)

    def test_reason_not_shown_for_a_real_review(self):
        execution = [{"type": "result", "result": "Review done"}]
        exec_path = self.path("exec.json", execution)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            crr.main(["report", "--mode", "review", "--head-sha", "abc", "--body-out", self.path("body.md"),
                      "--output-file", self.path("out.json", result()), "--execution-file", exec_path])
        with open(self.path("body.md"), encoding="utf-8") as f:
            self.assertNotIn("Reason reported", f.read())


class TestState(Base):
    def test_round_trip(self):
        _, body = self.report("review", result(BLOCKING))
        comment = self.path("comment.md", body)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            crr.main(["state", "--comment-file", comment, "--out", self.path("state.json")])
        self.assertIn("last_sha=abc1234def", out.getvalue())
        self.assertIn("last_status=reviewed", out.getvalue())
        with open(self.path("state.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["findings"][0]["id"], "F1")

    def test_summary_text_cannot_break_the_marker(self):
        _, body = self.report("review", result(dict(BLOCKING, summary="ends --> here | pipe")))
        self.assertEqual(crr.extract_state(body)["findings"][0]["summary"], "ends --> here | pipe")

    def test_no_previous_comment(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            crr.main(["state", "--comment-file", self.path("missing.md"), "--out", self.path("state.json")])
        self.assertIn("last_status=", out.getvalue())
        self.assertIsNone(crr.extract_state("no marker here"))


if __name__ == "__main__":
    unittest.main()
