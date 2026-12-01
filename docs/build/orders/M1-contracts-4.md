# Work order — M1 contracts, fourth pull request (joint)

**Flow:** none. This is a contract fix found by `/qa automate` on S-01-T2 ([#339](https://github.com/WaxyWaxman/WaxWorks/pull/339)).
**Milestone / track:** M1 / joint. There is no track, because `packages/contracts` is neither D's nor U's (conventions §5). **Both** owners review the pull request (workflow §4: *a change to `packages/contracts`*).
**Status:** Accepted, 2026-12-01, by the coordinator on sr-talbot's instruction in session ("Yes, new PR + accept"). *Was:* In review, 2026-11-30 — built with `/develop` on `build/m1-contracts-4`; Approved, 2026-11-30. *Before that:* Drafted, 2026-11-30, by the coordinator.
**Approved by:** sr-talbot, 2026-11-30, as drafted, in session ("Approve both"); recorded by the coordinator. At approval, scope is every id field (rows 2 and 3 stand). The `/qa stale` question stays open for `/qa`. Checklist row 3's citation amended 2026-12-01 by sr-talbot (finding 1). **Both** owners still review the pull request that builds it.
**Pull request:** [#341](https://github.com/WaxyWaxman/WaxWorks/pull/341)
**Register rows:** S-01-T2's product column, with [M1-seed-2](M1-seed-2.md). Either order alone lets the seeded System Administrator's acts through. Doing both was the human's choice (sr-talbot, 2026-11-30, in session: "Both").

## Scope

**The defect.** `sysadminHeader.p_actor_user_id` is `z.string().uuid()` (`packages/contracts/src/wrapper.ts:58-60`), and so is `header.p_actor_user_id` (`:17`). In Zod 4.6.5 (`packages/contracts/package.json:18`), `uuid()` accepts only RFC 9562 versions 1–8 with variant `8`–`b`, plus the nil and max UUIDs. Postgres's `uuid` type, which every one of these arguments is (`conventions.md:219-222`), accepts any 128-bit value in that textual form. So the contract refuses ids the database holds. The case that surfaced it is the seeded System Administrator's `00000000-0000-0000-5eed-000000000001` (`supabase/seed.sql:55`): every **S** act it makes through a contract returns `invalid_input`. Zod 4's `z.guid()` accepts the 8-4-4-4-12 hex form whatever its version and variant nibbles, which is the shape Postgres accepts.

**What this order builds.** The contracts check ids the way the database does. It changes one shared id schema in `wrapper.ts`, and every id field in `packages/contracts/src/` takes it, in place of `z.string().uuid()` (54 uses today, input and output). Tests are in `tests/contracts.test.ts` and `tests/contracts-m1.test.ts`. **No function, no migration, no fake behaviour change.** Built interactively with `/develop`.

**Doubt, for the approver:** the narrowest fix is the two `p_actor_user_id` fields alone (`wrapper.ts:17`, `:59`). The recommended scope is every id field. A contract stricter than its column refuses, on whichever field it next meets, any row the database holds with an id not minted by `gen_random_uuid()`: a fixture, an import, a hand-written runbook row (A-110's System Administrators are written by hand). Strike rows 2 and 3 to take the narrow fix.

**Reading list:** A-98 (`architecture.md:188`): *the wrapper parses in and out*; A-4, A-48: *validation here is ergonomics, and the function asserts again* (`wrapper.ts:14-15`); conventions §5's refusal table (`invalid_input`); `packages/contracts/src/wrapper.ts` in full. **`_TBD_` conventions this order hits:** none.

## Checklist

_Derived by the coordinator. Approved by a human before development starts._

| # | Decision | Binds this order because | Evidence required |
|---|---|---|---|
| 1 | A-110 — _"**The seed** writes one fabricated row … so local and CI can exercise the **S** functions"_, with the **S** header as `wrapper.ts:55-57` documents it from A-113 and A-110 (the actor is the System Administrator's Auth user id) | `sysadminHeader.p_actor_user_id` accepts `00000000-0000-0000-5eed-000000000001` and any other 8-4-4-4-12 hex id. It still refuses a value that is not one (`"not-a-uuid"`, the empty string, 35 or 37 characters) | unit — in `tests/contracts-m1.test.ts`, a test named for A-110: an **S** wrapper called on the fake with the seeded id is **not** refused `invalid_input`; the same wrapper with `"not-a-uuid"` is |
| 2 | A-98 — _"parse the input, call the function, parse the output"_, with A-4: the database is the authority, and the contract is ergonomics (`wrapper.ts:14-15`) | Every id field in `packages/contracts/src/`, inputs and outputs, uses the one shared id schema. None uses `z.string().uuid()`. The schema is exported once, from `wrapper.ts` or beside it, with a comment saying it matches Postgres `uuid` and why it is not `uuid()` | unit — a `test:repo` or `tests/contracts.test.ts` test: no file under `packages/contracts/src/` contains `.uuid()`; the shared schema accepts the seeded id and refuses `"not-a-uuid"` |
| 3 | A-108 — _"The typed wrapper mints the correlation id **before it validates**"_: the wrapper's own `invalid_input` throw for a malformed argument, with conventions §5's refusal table. *Amended 2026-12-01 by sr-talbot, in session ("Yes, all three"; finding 1). Was: conventions §5 alone, which names no decision* | Every existing test that asserts a malformed id is refused `invalid_input` (e.g. `tests/contracts-m1.test.ts:97-99`, `p_terminal_id: "not-a-uuid"`) still passes unchanged | integration — `pnpm test` (the contracts suites) green, quoted; the Evidence names any test touched and why |
| 4 | A-98 — _"`db-types` is regenerated by D in the same pull request as the migration"_ | No migration, so no `db-types` change. The typecheck of `apps/web` and `e2e` stays clean, because the inferred TypeScript type is still `string` | integration — `pnpm -r typecheck` green, quoted |

## Evidence

_Written by the developer. One row per Checklist row, in the same order._

| # | State | Test (name and `file:line`) | Run output | Note |
|---|---|---|---|---|
| 1 | Done | *A-110 — the seed's System Administrator can act through the S contracts (M1-contracts-4 row 1) › an S wrapper takes an id of any version and variant, and still refuses one that is not an id* at `tests/contracts-m1.test.ts:1611` | Before the change: `× an S wrapper takes an id of any version and variant…` — `AssertionError: promise rejected "ContractError: organization_create: input…" instead of resolving`. After: `✓ … an S wrapper takes an id of any version and variant, and still refuses one that is not an id 3ms` | `organization_create` on the fake with `00000000-0000-0000-5eed-000000000001` resolves; `"not-a-uuid"`, `""`, 35 and 37 characters are each `invalid_input` |
| 2 | Done | *A-98, A-4 — one id schema, matching Postgres uuid, on every id field (M1-contracts-4 row 2) › no contract uses Zod's uuid() in any form, no id field is typed with raw zod; the shared id schema takes the seeded id and refuses a non-id* at `tests/contracts-m1.test.ts:1622` | Before: `× no contract uses Zod's uuid()…` — `AssertionError: wrapper.ts: expected 'import { z } from "zod";…' not to match /\.uuid\(\)/`. After: `✓ … refuses a non-id 37ms` | `id = z.guid()` exported from `packages/contracts/src/wrapper.ts`, with its comment; all 54 `z.string().uuid()` uses across 23 files now use it; `git grep '.uuid()' -- packages/contracts` returns nothing |
| 3 | Done | *A-108 — … › an invalid_input error carries a request_id* at `tests/contracts-m1.test.ts:97` (`p_terminal_id: "not-a-uuid"`), unchanged | `✓ … an invalid_input error carries a request_id 5ms`; whole suite `env -u CLAUDECODE -u AI_AGENT -u CLAUDE_CODE_ENTRYPOINT pnpm test`: `Test Files 14 passed (14)`, `Tests 690 passed (690)`; `apps/web`: `Test Files 18 passed (18)`, `Tests 279 passed (279)` | No existing test touched; the only edit to `tests/` is the two new blocks of rows 1 and 2 |
| 4 | Done | `pnpm -r typecheck`, `pnpm -r lint` | `packages/contracts typecheck: Done`, `tests typecheck: Done`, `e2e typecheck: Done`, `apps/web typecheck: Done`, `packages/db-types typecheck: Done`; lint `Done` for all five | No migration, so no `db-types` change; the inferred type is still `string` |

## Findings

| # | Reviewer | Decision cited | `file:line` | Finding | Severity | Developer |
|---|---|---|---|---|---|---|
| 1 | qa-reviewer | the coverage gate (`check_coverage.py --order`) | `docs/build/orders/M1-contracts-4.md:28` | Checklist row 3 cites only `conventions §5`, so `check_coverage.py --order` exits 1 (*names no decision*). The coordinator wrote the row; the developer may not reword it. Needs the approver to amend the citation, e.g. to A-108, whose test `tests/contracts-m1.test.ts:97` is the row's evidence. `/code-review` raised it too | should | fixed: row 3 amended to cite A-108 by sr-talbot 2026-12-01. `check_coverage.py --order` now: *4/4 checklist rows accounted for* |
| 2 | architect | A-98 | `packages/contracts/src/wrapper.ts:14-16` | The comment *as Postgres's `uuid` type accepts it* overstates the match: `z.guid()` refuses the braced and unhyphenated forms Postgres accepts, which is the safe direction. Reword as *a subset of what Postgres's `uuid` accepts: the canonical 8-4-4-4-12 form, any version or variant*. qa-reviewer and `/code-review` raised it too | should | fixed 2026-12-01 (`/develop`): `wrapper.ts:14-21` now says *a subset of what Postgres's `uuid` type accepts*, and that braced and unhyphenated forms are refused, the safe direction |
| 3 | architect | A-98; row 2 | `tests/contracts-m1.test.ts:1630` | The guard `/\.uuid\(\)/` misses `z.uuidv4()`, `z.uuidv7()` and `z.uuid({ … })`, which would bring the defect back. Widen it to `/\.uuid(v\d)?\(/`. qa-reviewer adds that the test proves only that `.uuid()` is absent, not row 2's *every id field uses the one shared id schema*: a bare `z.string()` id field would pass | should | fixed 2026-12-01 (`/develop`): `tests/contracts-m1.test.ts:1629-1634` bans `/\.uuid(v\d)?\(/` and any `<name>_id: z.` field. Checked red by appending each to `wrapper.ts` and reverting: `z.uuidv4()` and `z.string().uuid({ version: "v4" })` → `AssertionError: wrapper.ts: expected … not to match /\.uuid(v\d)?\(/`; `z.object({ store_id: z.string() })` → `… not to match /\b\w+_id\??:\s*z\./`. Green: `pnpm run test:repo` → `Tests  690 passed (690)`; `pnpm -r typecheck`, `pnpm -r lint` clean |
| 4 | architect, qa-reviewer | A-110 | `e2e/S-01/S-01-T2.spec.ts:24-35` | The `fixme` comment and its reason string name `z.string().uuid()` as the blocker, which is false once this merges. QA's change that lifts the `fixme` replaces both | observation | |
| 5 | architect, qa-reviewer, `/code-review` | A-98 (the fake is the second `WaxClient`) | `packages/contracts/src/wrapper.ts:20`; `packages/contracts/src/fake/identity.ts` | Pre-existing, neither introduced nor widened here: `id` accepts uppercase hex, as `uuid()` did. Postgres lower-cases, but the fake compares strings with case kept, so an uppercase id can be `not_found` on the fake where the database matches | observation | |
| 6 | architect | A-98 (*parse the output*) | `packages/contracts/src/wrapper.ts:109-111` | Unchecked: if any output field typed `id` came from a `text` column rather than `uuid`, the contract was its only shape check, and that check is now looser. Not verified field by field | observation | |
| 7 | qa-reviewer, `/code-review` | — | `docs/build/orders/M1-contracts-4.md:7` | The `Pull request:` line read `_once opened_` while #341 was open | observation | fixed by the coordinator (the header is the coordinator's) |
| 8 | qa-reviewer (re-check) | — | `docs/build/orders/M1-contracts-4.md:38` | Evidence row 2 quoted the guard test's old title; 939c8a7 renamed it (`tests/contracts-m1.test.ts:1623`) | should | fixed 2026-12-01: row 2 names the test as it now is |
| 9 | qa-reviewer (re-check) | `architecture.md:1061` (a Checklist row is amended only by an owner) | `docs/build/orders/M1-contracts-4.md:28` | Row 3's amendment is attributed to sr-talbot by the coordinator only; the reviewer cannot check a statement made in session. sr-talbot's own confirmation on #341 would close it | should | — (a human's) |
| 10 | qa-reviewer (re-check) | A-98; row 2 | `tests/contracts-m1.test.ts:1629-1634` | Re-check confirmed findings 1-3 fixed: the guard fails on `z.uuidv4()`, `z.uuidv7()` (in a subdirectory), `uuid({ … })` and raw-zod `_id` fields, then passes restored; `test:repo` 690/690, typecheck, lint, both gates clean. The guard still misses a plural `_ids: z.array(z.string())`, a quoted `"store_id": z.`, and a bare `id: z.string()`; no contract has any of them today. The `describe` title still says *matching Postgres uuid* | observation | |

## Verdict

**Accepted, 2026-12-01.** Merged as [#341](https://github.com/WaxyWaxman/WaxWorks/pull/341) (`7da8fe3`, squash, by sr-talbot, 2026-12-01).

| Gate | Read |
|---|---|
| Every Checklist row accounted for | `check_coverage.py --order`: *4/4 checklist rows accounted for; 0 error(s)* |
| Blocking findings | none raised (findings 1-10) |
| Should findings | 1-3 and 8 fixed. 9 is a human's: see below |
| Suites green in a reviewer's own run | qa-reviewer re-check at `939c8a7` (finding 10): `test:repo` *Tests 690 passed (690)*; `pnpm -r typecheck`, `pnpm -r lint` clean; both gates exit 0. CI on #341: typecheck, lint, vitest, pgTAP, e2e (job 7), check all `SUCCESS` |
| `check_docs.py` | *0 error(s), 0 warning(s)* |
| Deferred rows | none, so no register row or open question to raise |

**Consequence accepted:** GitHub shows **no review** on #341. Workflow §1 and this order's header ask that **both** humans review a contract pull request. sr-talbot merged it. A review by GimpyMatey is not on record. This verdict does not discharge that. It is listed below for the owners.

### Needs a human

- **Scope.** Every id field (recommended) or the two `p_actor_user_id` fields. See the doubt under Scope. Owner: the approver.
- **`/qa stale` on merge.** CLAUDE.md says a `packages/contracts` change sends the product column of rows calling the entry to `Stale`. This change only widens what the contracts accept, and no automated row asserts that a non-RFC id is refused. Does a widening-only change still trigger `/qa stale`? If so, that is M-04-T1 and O-01-T1, the two `Automated` rows. Owner: `/qa`, for the human to decide.
- **Order of merge.** This order and M1-seed-2 are independent. Either may merge first. S-01-T2's `test.fixme` comes out in a QA pull request after both. *Settled: #341 merged first (2026-12-01 15:11 UTC), then #342 (15:44 UTC).*
- **GimpyMatey's review of the contract change.** Not on #341. A post-merge review on #341, or a note that it was waived, closes it. Owner: GimpyMatey, sr-talbot.
- **Finding 9: row 3's amendment.** It is attributed to sr-talbot by the coordinator only. sr-talbot's own comment on #341 confirms it. Owner: sr-talbot.
- **The guard's remaining gaps** (finding 10): plural `_ids`, quoted keys, and a bare `id` field. No contract has any of them today. A possible later tightening. Owner: either owner, if wanted.
- **S-01-T2's `fixme`.** Both halves of the fix are now on `main`, and CI job 7 passed on #341 and #342 with the `fixme` still in place. The QA change that lifts it is next. Owner: `/qa`.
