#!/usr/bin/env python3
"""PreToolUse hook for every session: the pull-request rules agents keep breaking.

Registered in .claude/settings.json on Bash, so it binds the coordinator, every
skill and every subagent. It refuses four things:

1. `gh pr merge` -- agents open pull requests, a human merges one
   (docs/build/workflow.md section 3, gate 6).
2. `gh pr create` onto any base but `main` or `staging` -- no stacked pull
   requests (docs/build/plan.md section 2, "Do not stack pull requests").
3. `gh pr create` from a branch that contains another open pull request's head
   commit -- a stack hidden behind a `main` base.
4. `git push` to `main`, or to a branch whose pull request is no longer OPEN --
   the push after a merge that went nowhere (#225 -> #226, and once more since).

Claude Code passes the tool call as JSON on stdin. Exit 2 blocks the call and the
message on stderr is shown to the model; exit 0 allows it. A command that is not
one of these is allowed at once, without calling git or gh. When git or gh cannot
answer (no network, not authenticated) the check fails open with a note on
stderr, as developer_paths.py does: a wrong refusal costs more than a missed one,
and branch protection is the backstop. It is a guard against the obvious, not a
sandbox -- a determined command can get around it.
"""

from __future__ import annotations

import json
import re
import shlex
import subprocess
import sys

ALLOWED_BASES = ("main", "staging")
PROTECTED_PUSH_TARGETS = ("main", "staging")

# Split a compound command into its simple commands.
SEPARATORS = re.compile(r"&&|\|\||;|\||\n")


def block(message: str) -> None:
    print(f"pr_guard: {message}", file=sys.stderr)
    sys.exit(2)


def run(args: list[str], cwd: str | None) -> str | None:
    try:
        out = subprocess.run(
            args, cwd=cwd, capture_output=True, text=True, timeout=20, check=True
        )
    except (OSError, subprocess.SubprocessError) as exc:
        print(f"pr_guard: could not run {' '.join(args)} ({exc}); allowing", file=sys.stderr)
        return None
    return out.stdout.strip()


def words(simple: str) -> list[str]:
    try:
        return shlex.split(simple, posix=True)
    except ValueError:
        return simple.split()


def strip_env(argv: list[str]) -> list[str]:
    """Drop leading VAR=value assignments and an `env` prefix."""
    i = 0
    if argv and argv[0] == "env":
        i = 1
    while i < len(argv) and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", argv[i]):
        i += 1
    return argv[i:]


def option(argv: list[str], *names: str) -> str | None:
    for i, a in enumerate(argv):
        for n in names:
            if a == n and i + 1 < len(argv):
                return argv[i + 1]
            if n.startswith("--") and a.startswith(n + "="):
                return a.split("=", 1)[1]
    return None


def current_branch(cwd: str | None) -> str | None:
    return run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd)


def check_pr_create(argv: list[str], cwd: str | None) -> None:
    base = option(argv, "--base", "-B")
    if base and base not in ALLOWED_BASES:
        block(
            f"refusing `gh pr create --base {base}`: no stacked pull requests. "
            f"Open it against {' or '.join(ALLOWED_BASES)} once the branch it "
            "depends on has merged."
        )
    head = option(argv, "--head", "-H") or "HEAD"
    raw = run(
        ["gh", "pr", "list", "--state", "open", "--json", "number,headRefName,headRefOid"],
        cwd,
    )
    if raw is None:
        return
    try:
        prs = json.loads(raw or "[]")
    except json.JSONDecodeError:
        return
    me = current_branch(cwd) if head == "HEAD" else head
    for pr in prs:
        if pr.get("headRefName") == me:
            continue
        sha = pr.get("headRefOid")
        if not sha:
            continue
        r = subprocess.run(
            ["git", "merge-base", "--is-ancestor", sha, head],
            cwd=cwd, capture_output=True,
        )
        if r.returncode == 0:
            block(
                f"refusing `gh pr create`: this branch contains the head of open "
                f"pull request #{pr.get('number')} ({pr.get('headRefName')}), so it "
                "would be a stacked pull request. Wait for that one to merge, then "
                "rebranch from origin/main."
            )


def push_target(argv: list[str], cwd: str | None) -> str | None:
    """The remote branch a `git push` writes, or None if it cannot be read."""
    positional = []
    skip = False
    for a in argv[2:]:
        if skip:
            skip = False
            continue
        if a in ("-o", "--push-option", "--repo", "--receive-pack", "--exec"):
            skip = True
            continue
        if a.startswith("-"):
            continue
        positional.append(a)
    if len(positional) < 2:
        return current_branch(cwd)
    ref = positional[1].lstrip("+")
    if ":" in ref:
        ref = ref.split(":", 1)[1]
    if ref == "HEAD" or ref == "":
        return current_branch(cwd)
    return ref.removeprefix("refs/heads/")


def check_push(argv: list[str], cwd: str | None) -> None:
    if "--delete" in argv or "-d" in argv:
        return
    target = push_target(argv, cwd)
    if not target:
        return
    if target in PROTECTED_PUSH_TARGETS:
        block(f"refusing a push to `{target}`: changes reach it through a pull request.")
    raw = run(
        ["gh", "pr", "list", "--head", target, "--state", "all",
         "--json", "number,state", "--limit", "1"],
        cwd,
    )
    if raw is None:
        return
    try:
        prs = json.loads(raw or "[]")
    except json.JSONDecodeError:
        return
    if prs and prs[0].get("state") != "OPEN":
        block(
            f"refusing a push to `{target}`: its pull request #{prs[0].get('number')} "
            f"is {prs[0].get('state')}, so the commit would go nowhere. Branch again "
            "from origin/main and open a new pull request."
        )


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError):
        sys.exit(0)
    if payload.get("tool_name") != "Bash":
        sys.exit(0)
    command = (payload.get("tool_input") or {}).get("command") or ""
    if "gh" not in command and "git" not in command:
        sys.exit(0)
    cwd = payload.get("cwd") or None

    for simple in SEPARATORS.split(command):
        argv = strip_env(words(simple.strip()))
        if len(argv) < 2:
            continue
        if argv[0] == "gh" and argv[1:3] == ["pr", "merge"]:
            block("refusing `gh pr merge`: agents open pull requests; a human merges them.")
        if argv[0] == "gh" and argv[1:3] == ["pr", "create"]:
            check_pr_create(argv, cwd)
        if argv[0] == "git" and argv[1] == "push":
            check_push(argv, cwd)
    sys.exit(0)


if __name__ == "__main__":
    main()
