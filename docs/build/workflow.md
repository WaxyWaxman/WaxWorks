# Wax Works — the build workflow

**Status:** Ratified 2026-09-17 (files for work orders; a path hook on the developer subagent; developer as both skill and subagent)
**Amended:** 2026-11-29 (sr-talbot; GimpyMatey's assent pending) — **models by role**: planners and qa-reviewer on Opus, the architect on Fable, the developer on Sonnet, so neither reviewer is the model that wrote the code; and **`scripts/hooks/pr_guard.py`** on every session's Bash, refusing `gh pr merge`, stacked pull requests, and pushes to `main`, `staging` or a branch whose pull request is no longer open (§1)
**Amended:** 2026-09-21 — a blocking finding whose remedy is not code is **`discharged`** by a human naming what discharged it, rather than having no terminal state at all. Surfaced by M0 finding 28, which can never be marked `fixed` (§2, §4)
**Owners:** sr-talbot, GimpyMatey

How a `Specified` flow becomes reliable code once we are past the prototype. It
reuses what the documents already do — append-only decisions, the [end-to-end
register](../qa/e2e-register.md), `check_docs.py`, and the rule that whatever
judges is not the thing that writes — and adds one role, one artifact, and one
deterministic gate.

Two tracks after M0, as [architecture](../architecture.md) §8 says: **D** (the
database) and **U** (the screens), meeting at `packages/contracts`. Per flow per
milestone, the unit of work is a **work order** — a file, not a conversation —
that carries the requirement checklist in and the evidence out. The developer
never writes its own checklist and never judges its own evidence.

```
                 human approves                       human merges
                      │                                    │
 spec ──► /work-order ─► developer ─► CI gates ─► reviewers ─► coordinator ─► /qa ready ─► e2e
 (Specified)   │            │            │           │              │
         checklist      evidence     coverage    findings      verdict per item
         derived from   per item,    script:     cite a        Done / Deferred /
         decisions,     test-first   nothing     decision,     Blocked / N-A —
         not by dev                  unaccounted run tests     never blank
```

---

## 1. Roles and what each may write

| Role | Entry point | Writes | Never writes | Enforced by |
|---|---|---|---|---|
| **Coordinator** | the main session | [`docs/build/plan.md`](plan.md) at the end of every session; [`docs/build/status.md`](status.md); the Scope, Checklist and Verdict sections of a work order; routes | code, tests, decisions | convention |
| **Planning** | `/plan-check`, `/flow-clarify`, `/flow-new`, `/spec-audit` + `spec-auditor` | `docs/flows/`, `docs/PRD.md`, `docs/lexicon.md` | code | existing |
| **Architect** | `/architecture` + `architect` (read-only) | `docs/architecture.md` | code | existing |
| **Developer** | `/develop <order>` (interactive) and the `developer` subagent (runs one order to completion in its own worktree and reports back). Both code to [`conventions.md`](conventions.md) | **D:** `supabase/`, `packages/db-types/`; **U:** `apps/web/`; the unit and integration tests for its track; the Evidence section of its work order | the other track's tree, `e2e/`, `docs/flows/`, `docs/architecture.md`, `docs/PRD.md`, `docs/lexicon.md`, `docs/qa/`, `docs/prototype.md`, `docs/build/conventions.md`, `.claude/`, `.github/`, `scripts/check_*.py`; `packages/contracts/` except through a contract pull request both humans review | `tools:` on the subagent, and a `PreToolUse` hook (`scripts/hooks/developer_paths.py`) that refuses an Edit, Write, or write-shaped Bash command on those paths — and on the other track's tree, read from the one `Approved` or `In review` order in the worktree. The interactive skill is bound by convention only — a human is at the keyboard |
| **QA** | `/qa` + `qa-reviewer` (read-only; runs tests) | `e2e/`, `docs/qa/` | product code | existing |

**Models by role** (2026-11-29). Set in each agent's and skill's `model:` frontmatter:

| Role | Model | Where it is set |
|---|---|---|
| Planning | Opus | `spec-auditor`; `/plan-check`, `/flow-clarify`, `/flow-new`, `/spec-audit` |
| Developer | Sonnet | `developer`; `/develop` |
| QA reviewer | Opus | `qa-reviewer` |
| Architect | Fable | `architect`; `/architecture` |

A skill with no `model:` runs on the session's model: `/work-order`, `/qa`, and the gate-4 `/code-review`. So the coordinator session should not be on Sonnet, or gate 4 is judged by the developer's own model. **Consequence accepted:** a weaker writer than its judges. Expect more findings and rework passes per order. Tests-first, `check_coverage.py` and CI catch a weak writer deterministically; nothing deterministic would catch a weak reviewer. The two reviewers are on different models from each other and from the developer. They are still one model family, so this reduces correlated misses but does not remove them.

**Pull-request rules as a hook.** `scripts/hooks/pr_guard.py`, registered in `.claude/settings.json`, refuses `gh pr merge` (gate 6), `gh pr create` onto a base other than `main` or `staging` or from a branch that contains another open pull request's head (no stacked pull requests), and `git push` to `main`, to `staging`, or to a branch whose pull request is `MERGED` or `CLOSED`. It fails open when `gh` cannot answer; branch protection is the backstop.

Two rules keep the hand-offs clean. **A reviewer receives the work order and the
diff, never the developer's narrative** — so it cannot anchor on a claimed
completion. And **every hand-off is a file with a fixed shape**, so a missing
section is visible rather than forgotten.

---

## 2. The work order

`docs/build/orders/<ID>-<track>-M<n>.md`, from
[`docs/templates/work-order-template.md`](../templates/work-order-template.md).
Created by `/work-order <ID> <track>` from the spec, **before any code**.

| Section | Written by | Content |
|---|---|---|
| **Scope** | coordinator | Flow, milestone, track, the contract entries it implements, the pull request once one exists |
| **Checklist** | coordinator, derived | One row per live decision the flow and its *Inherited from other flows* section bind to this track, plus every A-n that constrains it (A-4 definer functions, A-5 tenancy, A-15/A-47 money, A-28 flags, …). Each row: the decision → the evidence required — `unit`, `integration`, or `manual` with the reason a test cannot hold it |
| **Register rows** | coordinator | The [register](../qa/e2e-register.md) rows this order must make automatable |
| **Evidence** | developer | Per checklist row, exactly one of: **`Done`** — test name, `file:line`, and the run output quoted; **`Deferred`** — why, who owns it, and where it is recorded (a `Blocked` register row, or an open question); **`Blocked`** — the open question, routed to the flow that owns it; **`N/A`** — why this decision does not bind this track. **A blank cell fails the gate** |
| **Findings** | reviewers | Per finding: the decision cited, `file:line`, severity; the developer marks each **`fixed`** or **`disputed`**. A **human** may mark a blocking finding **`discharged`** — its remedy is not code — **in two places, both required**: `discharged` appended to the finding's own cell, so the table still reads correctly on its own, **and** an entry in the **Verdict** naming what discharged it — a ratified decision, a merged pull request, or a recorded open question with an owner — and who signed it. The cell keeps the table honest; the Verdict is where a person puts their name to it. As with a `Deferred` Evidence cell, **that record must exist, and is read before it is cited**. Nothing here is ever deleted |
| **Verdict** | coordinator | `Accepted` or `Returned`, and the **Needs a human** list |

A human approves the Checklist before development starts. **That approval is the
moment scope is fixed**: a decision missing from the list is a coordinator error
you can see in the diff, not a developer omission you cannot.

---

## 3. The gates, in order

1. **Deterministic, in CI** — typecheck, lint, the unit suites (vitest; pgTAP),
   `python scripts/check_docs.py`, and **`python scripts/check_coverage.py --order <file>`**:
   for every decision on the order's Checklist, grep the test trees for
   `<ID> d<n>` or `<ID> decision <n>`; **fail if any row is unaccounted for** — no
   test named for it and no `Deferred` / `Blocked` / `N/A` in its Evidence cell.
2. **`qa-reviewer`** — conformance per Checklist row, citing decisions; **it runs
   the suites itself** and quotes the output. Unaccounted rows are reported first.
3. **`architect`** — the diff against A-4, A-5, A-15/A-47, A-28/A-28a: RLS on
   every table, no client writes, integer money, a flag written on every path
   with an actor, manager-only still gated. A security finding blocks. On a pull
   request into `staging`, the CI security review's inline comments
   (A-96, not yet ratified) are carried into the order's Findings table first,
   as input to this pass; that job never blocks on its own.
4. **`/code-review`** — quality only.
5. **The developer fixes**; reviewers re-check the findings only, not the whole
   order. A finding the developer cannot fix is marked `disputed` with its
   question, which makes it a **Needs a human** item; a *blocking* one then
   ends `fixed` or `discharged` and never stays `disputed`, because a
   `disputed` blocking finding is what an order cannot be accepted over.
6. **A human merges.** Agents open pull requests; they never merge one.
7. When both tracks' orders for a milestone are `Accepted`, the coordinator writes
   the row in [`status.md`](status.md) — the pull requests and the contract
   commit — and `/qa ready <milestone>` becomes answerable. Then `/qa automate`
   per register row, and the register's product column moves.

---

## 4. Human gates

These are the moments where an agent stops and a person decides. Every agent
report ends with a **Needs a human** section in this shape — the question, the
options, the flow that owns it — and the coordinator collects them into the
order's Verdict.

| Gate | Who | What they are deciding |
|---|---|---|
| Work-order approval | either owner | That the Checklist is the whole scope |
| Contract pull request | **both** owners | A change to `packages/contracts` — the only coordination ritual §7 imposes |
| Supersession | either owner | A decision an order found wrong — via `/plan-check`, never by the developer editing the flow |
| Open question | either owner | A step whose outcome the spec does not state — the order's row is `Blocked` until answered |
| Merge | either owner | The pull request, with the order's Verdict `Accepted` |
| A-n ratification | either owner | Anything `/architecture` drafted while the order ran |
| Discharge a blocking finding | either owner | That a `blocks` finding whose remedy is **not code** is answered by a record rather than a fix — appending the mark to the finding's cell **and** naming that record in the Verdict, with their name. An agent never writes `discharged`; `disputed` alone never satisfies acceptance |

---

## 5. The five risks, and where each is caught

| Risk | Mitigation | Where it bites |
|---|---|---|
| **Hallucinated completion** | Test-first — a failing test named for the decision exists before the code; evidence per row with the run output quoted; the reviewer re-runs everything; `check_coverage.py` fails the build on an unaccounted decision; the reviewer never sees the narrative | Gates 1–2 |
| **Unclear hand-offs** | Every hand-off is a file with a fixed shape; the roles table; subagent `tools:` and the path hook | §1, §2 |
| **No independent check** | Three reviewers, none of which wrote the code; deterministic checks before model judgement; findings cite `file:line` and a decision, or are labelled opinion | Gates 2–4 |
| **Dropped requirements** | The Checklist is derived from the spec by the coordinator, not the developer; four exhaustive terminal states, blank fails; `Deferred` must name an owner and be written into the register as `Blocked` so it survives the pull request | §2, gate 1 |
| **Decisions made by the wrong party** | Fixed human gates; **Needs a human** on every report; agents propose and nobody ratifies | §4 |

---

## 6. Milestone rhythm

```
M0  contracts skeleton (joint, human-reviewed)
    └─ per milestone Mn, per flow in it:
         /work-order <ID> D    /work-order <ID> U      ← coordinator, human approves
         developer (D)         developer (U)           ← test-first, evidence per row
         gates 1–5             gates 1–5               ← CI, qa-reviewer, architect
         human merges          human merges
         └─────────── both Accepted ───────────┘
                          status.md row
                          /qa ready Mn  →  /qa automate  →  register product column
```

The prototype is outside this loop. It is walked, not built against
([`/qa walk`](../../.claude/skills/qa/SKILL.md)); nothing in the register's
prototype column gates a milestone.

---

## 7. Unattended runs: notifications

_Status: recommended by sr-talbot 2026-11-29, GimpyMatey's assent pending. No unattended run exists yet; this is the rule the first one is built to._

A run with nobody at the keyboard reaches a person in two ways, both required:

| Event | Phone (Claude) | GitHub |
|---|---|---|
| **Blocked**: a row `Blocked`, a `disputed` blocking finding, a hook refusal the run cannot route around, or a cap hit (turns, spend, rework passes) | `PushNotification` **at once**, leading with the order and the gate: `O-01-D-M1 blocked: row 12 needs a human (open question, E-01)` | A comment on the order's pull request naming the **Needs a human** item. The run then moves to the next order; it never waits |
| **Complete**: the last order of the run is at a terminal state | `PushNotification` once: orders run, pull requests opened, how many are blocked, spend | The pull requests themselves |
| **Failed**: crash, CI unreachable, environment broken | `PushNotification` with the one-line error | None |

- **One push per event, under 200 characters, no secrets, no decision text beyond the row number.** A push is a pointer to the pull request, not the record. The record is the order file.
- **The phone only gets it if Remote Control is connected** for the run's session (Settings → Claude Code → *Connect new sessions to Remote Control*). Otherwise the push stops at the desktop.
- **GitHub does not notify you of your own actions.** A run using sr-talbot's `gh` token cannot request sr-talbot's review or usefully @-mention them. GitHub notifications reach whichever owner did *not* run the job, or both once runs use a separate bot account or GitHub App. Opening one is an open question below.

## Open questions

- **A bot identity for unattended runs**, so GitHub notifies both owners of a run's pull requests and comments, and branch protection can tell agent pushes from human ones. Owner: the user.

- **Where `e2e/` lives** and whether `docs/build/orders/` needs an index —
  neither is in [architecture](../architecture.md) §7. Owner: `/architecture`.
- ~~**Which suites run in CI at M0.**~~ **Closed by A-97:** six jobs wired at M0;
  Playwright a seventh, with the first `/qa automate`.
- **The interactive `/develop` skill has no path hook.** A hook in
  `settings.json` would bind the whole session, coordinator included. Accepted
  for now because a human is at the keyboard; revisit if an order is ever run
  interactively without one. Owner: the user.
- ~~**The stack conventions the developer needs and the architecture does not yet
  give.**~~ **Closed by A-97 to A-103** on 2026-09-20; recorded in
  [`conventions.md`](conventions.md), which now carries no `_TBD_`. Two items
  stayed open in [architecture](../architecture.md) §11: enforcement of A-91's
  key rule, and the preview access protection.
