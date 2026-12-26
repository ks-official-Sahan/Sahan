"""Run: python3 .github/claude-review/test_summarize.py"""

import unittest

from summarize import BODY_LIMIT, build


def run(results=None, meta=None, files=("a.ts", "b.ts")):
    plan = {"names": ["000", "001"], "batches": [[files[0]], [files[1]]], "head": "4641abdc", "mode": "full", "excluded": [],
            "done_before": [], "scope_files": 2, "scope_base": "1aadcea5", "state": {}, "valid_lines": {files[0]: [[1, 500]]}}
    return build(plan, results or {}, meta or {}, {"KIND": "comment"})


def finding(line=3, severity="High", problem="No gate", fix="Add one"):
    return {"severity": severity, "path": "a.ts", "line": line, "category": "security", "problem": problem, "fix": fix}


class Refused(unittest.TestCase):
    def test_stops_only_when_every_batch_is_refused(self):
        refused = {"refused": "no access"}
        stopped = run(meta={"000": refused, "001": refused})
        self.assertFalse(stopped["continue"])
        self.assertIn("no access", stopped["banner"])
        self.assertTrue(run(meta={"000": refused, "001": {}})["continue"])
        self.assertTrue(run()["continue"])


class FixPrompt(unittest.TestCase):
    def review(self, findings):
        return run({"000": {"findings": findings}, "001": {"findings": []}})["review"]

    def test_one_prompt_per_comment_and_one_for_all(self):
        review = self.review([finding(), finding(line=9, severity="Low", problem="Nit")])
        self.assertIn("Prompt to fix all issues (2)", review["body"])
        self.assertEqual(len(review["comments"]), 2)
        for comment in review["comments"]:
            self.assertIn("Prompt to fix this issue", comment["body"])
            self.assertEqual(comment["body"].count("@a.ts"), 1)

    def test_code_in_a_finding_cannot_close_the_block(self):
        body = self.review([finding(fix="```ts\nx()\n```")])["comments"][0]["body"]
        self.assertIn("\n````text\n", body)
        self.assertTrue(body.endswith("\n````\n\n</details>"))

    def test_no_findings_no_prompt(self):
        self.assertNotIn("Prompt to fix", self.review([])["body"])

    def test_a_long_review_keeps_the_prompt_whole(self):
        review = self.review([finding(line=n, problem=f"{n} " + "x" * 900) for n in range(1, 100)])
        self.assertLess(len(review["body"]), BODY_LIMIT + 100)
        self.assertTrue(review["body"].endswith("</details>"))
        self.assertIn("more findings did not fit here", review["body"])


if __name__ == "__main__":
    unittest.main()
