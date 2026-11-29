#!/usr/bin/env python3
"""
linear.py - read a Linear issue and post a comment on it, for agent runs that have no Linear tool
(the `Ship` workflow in GitHub Actions). Used by the `ship` skill (.claude/skills/ship/SKILL.md).

Reads the API key from the environment variable LINEAR_API_KEY (a Linear personal API key; the
comment shows as the key's owner). The key is never printed.

Usage:

  python3 scripts/linear.py get CAP-41
      Prints the issue as JSON: identifier, title, url, description, labels, and the comments
      oldest first (author, createdAt, body).

  python3 scripts/linear.py comment CAP-41 --body-file comment.md
      Posts the file's text as a comment on the issue and prints the comment's URL.

Exit codes: 0 done; 1 the Linear API refused the call or could not be reached; 2 usage error
(no LINEAR_API_KEY, bad issue code, empty or unreadable body file). Standard library only.
"""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request

API_URL = "https://api.linear.app/graphql"
ISSUE_CODE = re.compile(r"^[A-Z][A-Z0-9]*-[1-9][0-9]*$")
TIMEOUT_SECONDS = 30

ISSUE_QUERY = """
query Issue($id: String!) {
  issue(id: $id) {
    id
    identifier
    title
    url
    description
    labels { nodes { name } }
    comments(first: 250) { nodes { createdAt body user { name } } }
  }
}
"""

COMMENT_MUTATION = """
mutation Comment($issueId: String!, $body: String!) {
  commentCreate(input: { issueId: $issueId, body: $body }) {
    success
    comment { url }
  }
}
"""


class LinearError(Exception):
    """The Linear API refused the call or could not be reached."""


def http_post(url, headers, payload):
    """POST JSON and return the decoded JSON reply. Raises LinearError."""
    request = urllib.request.Request(
        url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise LinearError(f"HTTP {e.code} from the Linear API") from None
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise LinearError(f"cannot reach the Linear API: {getattr(e, 'reason', e)}") from None
    except ValueError:
        raise LinearError("the Linear API returned a reply that is not JSON") from None


def graphql(api_key, query, variables, post=http_post):
    """Run one GraphQL call and return its `data`. Raises LinearError on any error in the reply."""
    headers = {"Authorization": api_key, "Content-Type": "application/json"}
    reply = post(API_URL, headers, {"query": query, "variables": variables})
    if not isinstance(reply, dict):
        raise LinearError("the Linear API returned an unexpected reply")
    errors = reply.get("errors")
    if errors:
        messages = "; ".join(str(e.get("message", e)) for e in errors if isinstance(e, dict)) or str(errors)
        raise LinearError(f"the Linear API refused the call: {messages}")
    data = reply.get("data")
    if not isinstance(data, dict):
        raise LinearError("the Linear API returned no data")
    return data


def fetch_issue(api_key, code, post=http_post):
    """The issue as a plain dict, comments oldest first. Raises LinearError."""
    issue = graphql(api_key, ISSUE_QUERY, {"id": code}, post).get("issue")
    if not issue:
        raise LinearError(f"issue {code} not found")
    comments = sorted(
        ((issue.get("comments") or {}).get("nodes") or []), key=lambda c: c.get("createdAt") or ""
    )
    return {
        "id": issue.get("id"),
        "identifier": issue.get("identifier"),
        "title": issue.get("title"),
        "url": issue.get("url"),
        "description": issue.get("description") or "",
        "labels": [l.get("name") for l in ((issue.get("labels") or {}).get("nodes") or [])],
        "comments": [
            {
                "author": (c.get("user") or {}).get("name") or "unknown",
                "createdAt": c.get("createdAt"),
                "body": c.get("body") or "",
            }
            for c in comments
        ],
    }


def post_comment(api_key, code, body, post=http_post):
    """Post `body` on the issue and return the comment URL. Raises LinearError."""
    issue = graphql(api_key, "query Id($id: String!) { issue(id: $id) { id } }", {"id": code}, post).get("issue")
    if not issue or not issue.get("id"):
        raise LinearError(f"issue {code} not found")
    result = graphql(api_key, COMMENT_MUTATION, {"issueId": issue["id"], "body": body}, post).get("commentCreate") or {}
    if not result.get("success"):
        raise LinearError("the Linear API did not create the comment")
    return (result.get("comment") or {}).get("url") or ""


def main(argv=None, env=None, post=http_post):
    env = os.environ if env is None else env
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    get = sub.add_parser("get", help="print the issue and its comments as JSON")
    get.add_argument("issue", help="issue code, e.g. CAP-41")
    comment = sub.add_parser("comment", help="post a comment on the issue")
    comment.add_argument("issue", help="issue code, e.g. CAP-41")
    comment.add_argument("--body-file", required=True, help="file with the comment text (Markdown)")
    args = parser.parse_args(argv)

    if not ISSUE_CODE.match(args.issue):
        sys.stderr.write(f"linear.py: not an issue code: {args.issue!r} (expected e.g. CAP-41)\n")
        return 2
    api_key = (env.get("LINEAR_API_KEY") or "").strip()
    if not api_key:
        sys.stderr.write("linear.py: LINEAR_API_KEY is not set\n")
        return 2

    try:
        if args.command == "get":
            print(json.dumps(fetch_issue(api_key, args.issue, post), indent=2, ensure_ascii=False))
            return 0
        try:
            with open(args.body_file, encoding="utf-8") as f:
                body = f.read()
        except OSError as e:
            sys.stderr.write(f"linear.py: cannot read {args.body_file}: {e.strerror}\n")
            return 2
        if not body.strip():
            sys.stderr.write("linear.py: the comment body is empty\n")
            return 2
        print(post_comment(api_key, args.issue, body, post))
        return 0
    except LinearError as e:
        sys.stderr.write(f"linear.py: {e}\n")
        return 1


if __name__ == "__main__":
    sys.exit(main())
