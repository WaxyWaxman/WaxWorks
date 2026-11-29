---
name: code-review
description: Review a code diff for how it is written — conformance to docs/build/conventions.md and CONTRIBUTING.md, plus the Fowler code-smell baseline. The standards lane, distinct from /qa (spec conformance) and /architecture (security, structure). Use when the user wants a change reviewed for convention breaches or code smells, "review this branch for cleanliness", or before a work order goes In review. Reports only; the developer applies fixes.
---

# Code review — the standards lane

Does the change follow the conventions we wrote down, and does it read cleanly?
That is the whole question here. **Spec conformance, error states, abuse paths and
a work order's evidence are `/qa`'s**; **security, structure and tech choice are
`/architecture`'s**. This lane does not re-judge either — it reviews the one thing
neither systematically does: the code against
[`docs/build/conventions.md`](../../../docs/build/conventions.md) and the
[Fowler smell baseline](../../agents/code-reviewer.md), the stack recipe plus the
refactoring eye that applies even where nothing is written down.

**Report, do not fix.** Only the developer writes code — through `/develop` or the
`developer` subagent, inside its track's tree. A fix you find is a finding handed
back to them, never an edit you make here. That keeps the rule the whole build
workflow rests on: whatever judges is not the thing that writes.

## 1. Pin the fixed point

Default to the branch: `origin/main...HEAD` (three-dot, against the merge-base).
If the user named a fixed point — a commit, tag, `HEAD~5` — use that. Before
anything else, confirm it resolves and the diff is non-empty, so a bad ref fails
here and not inside a subagent:

```bash
git rev-parse <fixed-point>
git diff --stat <fixed-point>...HEAD
git log <fixed-point>..HEAD --oneline
```

An empty diff or an unresolvable ref stops the review — say which and ask.

## 2. Deterministic pass first

The lint and typecheck gates catch formatting, unused code, type errors and the
ESLint rules; CI runs them on every pull request (conventions.md §1, A-102). Run
them and let them own what they own — do not hand-report what they already caught:

```bash
pnpm lint
pnpm typecheck
```

Report outcomes as they happened. If a gate fails, that is the first finding and it
is the developer's to clear before a convention review is worth doing — say so and
show the output; never infer a pass from reading the code.

## 3. The read-heavy pass

For anything past a handful of files, delegate to the `code-reviewer` subagent and
aggregate what it returns — a fresh context keeps the reading off this conversation.
Give it the fixed point; it carries the conventions reading list and the smell
baseline itself. For a small diff, do the pass here against the checks below.

## Checks

Only files the diff touches.

### 1. Documented conventions
Every rule in `conventions.md` and `CONTRIBUTING.md` that bears on the hunk:
workspace layout and where a file may live; the `SECURITY DEFINER` / RLS shapes on
the **D** track and the component and typed-wrapper shapes on **U**; the money path
— integer minor units, `_ppm` rates applied once, rounded half away from zero, no
float (A-15/A-47); test naming (`describe("<ID> d<n> — …")`); the commands. A
breach is a **hard violation** — cite the file and quote the rule.

**The rule must be live.** `conventions.md` quotes each rule from `architecture.md`
with its A-n, and decisions here are superseded often. Re-read the rule before
citing it; where it disagrees with the architecture, the architecture wins and the
convention is the bug (conventions.md preamble) — report that against the
convention. Check `docs/lexicon.md` before flagging a name: a retired term usually
means the behaviour changed too.

### 2. The smell baseline
The twelve smells in [`.claude/agents/code-reviewer.md`](../../agents/code-reviewer.md)
— Mysterious Name, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession,
Repeated Switches, Shotgun Surgery, Divergent Change, Speculative Generality,
Message Chains, Middle Man, Refused Bequest. Each is a **judgement call**: name it,
quote the hunk, give the one-line fix. A documented convention overrides any smell.

**Skip anything tooling enforces.** Formatting, unused vars, type errors and the
lint rules are the gates' in step 2, not findings here.

## Report

1. **Hard violations** — each citing a documented rule (file + rule quoted) and the
   `path:line` that breaks it. Ordered by consequence.
2. **Smells** — each named, hunk quoted, one-line fix. Judgement calls.
3. **Observations** — your taste, clearly separated.

End with one line: counts per category and the worst in each, if any. If a category
is clean, say so plainly. Hand fixes back to `/develop`; file any spec gap you
tripped over as an open question for `/flow-clarify`, not a requirement you invent.
