# Work order — M1 seed, second pass (D)

**Flow:** none. The seed serves every M1 flow and belongs to none ([architecture](../../architecture.md) A-101, A-145), as for [M1-seed](M1-seed.md) (`Accepted` 2026-11-29).
**Milestone / track:** M1 / D. *As for M1-seed: the lane hook reads a track only from an `<ID>-<D|U>-M<n>.md` name, so it enforces none for this file. The work is D's tree alone (`supabase/`), and the developer keeps to it.*
**Status:** Approved, 2026-11-30. *Was:* Drafted, 2026-11-30, by the coordinator.
**Approved by:** sr-talbot, 2026-11-30, as drafted, in session ("Approve both"); recorded by the coordinator. At approval, the recommended value `00000000-0000-4000-8000-5eed00000001` is the one row 1 means. The merge-together and local-reset items stay with their owners.
**Pull request:** _once opened_
**Register rows:** S-01-T2's product column, held by `test.fixme` since [#339](https://github.com/WaxyWaxman/WaxWorks/pull/339). This order alone does not unblock it. The e2e constant is QA's (see Scope), and [M1-contracts-4](M1-contracts-4.md) loosens the check from the other side.

## Scope

**The defect.** The fabricated System Administrator's `auth_user_id` is `00000000-0000-0000-5eed-000000000001` (`supabase/seed.sql:55`; M1-seed row 3, A-110 as A-145 amends it). That value is a valid Postgres `uuid` but not an RFC 9562 UUID: its version nibble is `0` and its variant nibble is `5`. `sysadminHeader.p_actor_user_id` is `z.string().uuid()` (`packages/contracts/src/wrapper.ts:58-60`), which in Zod 4 accepts only versions 1–8 with variant `8`–`b`, plus the nil and max UUIDs. So every **S** function the seeded System Administrator calls through a contract is refused `invalid_input` ("Check the fields") before it reaches the database. `/qa automate` found this on S-01-T2 (register, S-01-T2's product note; `e2e/S-01/S-01-T2.spec.ts:20-30`). pgTAP never sees it, because pgTAP calls the functions directly.

**What this order builds.** The seed's fabricated id becomes an RFC 9562 version-4-form constant. Every test under `supabase/` that names the old value names the new one instead. **No migration, no function, no contract change.** The contract half is M1-contracts-4.

**Not this order's to write** (workflow §1). QA changes these after this order merges, in a QA pull request:
- `e2e/fixtures/stack.ts:22` (`SYSADMIN_AUTH_USER_ID`), which `auth.setup.ts` and `openSysadminWindow` read;
- S-01-T2's `test.fixme`;
- the register's S-01-T2 note.

Until then, the e2e setup creates the Auth user under the old id while the seed's row holds the new one, so job 7's sign-in setup fails for the System Administrator. **Consequence accepted:** the QA pull request must land straight after this one, or job 7 stays red between the two merges. To avoid that window, the two pull requests can merge together. That is the human's call at merge (Needs a human).

**Contract entries:** none consumed or changed.

**Reading list:** [M1-seed](M1-seed.md) rows 2, 3 and 17 and their Evidence (`0060_seed.test.sql:29`, `:48-87`, `:177-194`); `architecture.md` A-110 (`:212`), A-145, A-171 (`:202`); `supabase/seed.sql:40-70`; [conventions](../conventions.md)' seed paragraph. **`_TBD_` conventions this order hits:** none.

## Checklist

_Derived by the coordinator from A-110 as A-145 and A-171 amend it, and from M1-seed's rows that name the value. Approved by a human before development starts._

| # | Decision | Binds this track because | Evidence required |
|---|---|---|---|
| 1 | A-110 — _"**The seed** writes one fabricated row under A-101's bootstrap exception, with a comment naming this decision, so local and CI can exercise the **S** functions; production never holds it."_ | *So local and CI can exercise the **S** functions.* Through the contracts they currently cannot. The row's `auth_user_id` becomes the RFC 9562 version-4-form constant approved under Needs a human (recommended: `00000000-0000-4000-8000-5eed00000001`). The comment naming A-110 stays, and says why the value has this shape | unit — pgTAP: exactly one `system_administrators` row, active, with the new `auth_user_id`; and a pgTAP or `test:repo` assertion that the seeded value matches `^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`, the shape Zod 4's `uuid()` accepts. That assertion keeps the defect from returning when someone hand-picks a memorable id later |
| 2 | A-145 — _"the fabricated row is the actor the seed's `organization_create` runs as"_ | The seed's `sysadmin` claims (`sub`) and the actor on the Organization's `organization_created` log entry are the new value | unit — pgTAP: the Organization's `log -> 0` actor is the new value (M1-seed row 2's assertion, re-pointed) |
| 3 | A-101, A-87 — _"a change to A-87's hook breaks the seed first"_ (M1-seed row 17) | `pg_temp.seed_block1_claims()` (`0060_seed.test.sql:177-194`) holds block 1's claims as a literal, so it changes with the value | unit — the `0060` block-1-claims assertion green with the new value |
| 4 | A-171 — _"The seed writes no enrolment window: the fabricated System Administrator row stays as A-110 and A-145 made it, `enrolment_open_until` null"_ | Unchanged. The new row still carries no window | unit — `0060_seed.test.sql:56-71`'s A-171 assertion green, unchanged except the id |
| 5 | A-101 — _"a definer function that refuses a seeded value fails `db reset` for every developer at once — intended"_ | Every test under `supabase/tests/` that names the old value names the new one, **without weakening what it asserts**. The terminal id `00000000-0000-0000-5eed-0000000000a1` (`0060:216-219`) is a test fixture that no contract parses: listed in the Evidence and left alone unless a test passes it through a contract | integration — `supabase db reset`, `supabase test db`, `pnpm test:auth`, `pnpm test:repo` all green, quoted; `git grep 5eed-000000000001` returns nothing under `supabase/` |

## Evidence

_Written by the developer. One row per Checklist row, in the same order._

| # | State | Test (name and `file:line`) | Run output | Note |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |

## Findings

| # | Reviewer | Decision cited | `file:line` | Finding | Severity | Developer |
|---|---|---|---|---|---|---|
| | | | | | | |

## Verdict

_Not yet._

### Needs a human

- **The new value.** Recommended: `00000000-0000-4000-8000-5eed00000001`. It keeps the `5eed` marker that makes it findable, and puts `4` and `8` in the version and variant nibbles. Any RFC 9562 version-4-form constant works. *Approved 2026-11-30 by sr-talbot, as recommended.*
- **Merging with the QA pull request.** Merge this order's pull request together with the QA one that changes `e2e/fixtures/stack.ts:22`, or accept job 7 being red between the two merges. Owner: the merger.
- **Local stacks.** A database seeded under the old id keeps it until `supabase db reset`, because the seed refuses an existing Organization (A-165). The shared stack `qa-agent-playwright-13fffc` belongs to its owner to reset. No agent resets it.
