# Work order — M1 seed, third pass (D)

**Flow:** none. The seed serves every M1 flow and belongs to none ([architecture](../../architecture.md) A-101, A-145), as for [M1-seed](M1-seed.md) and [M1-seed-2](M1-seed-2.md). Its rows cite A-n decisions and the flow decisions of the functions it calls.
**Milestone / track:** M1 / D. *As for M1-seed: the lane hook reads a track only from an `<ID>-<D|U>-M<n>.md` name, so it enforces none for this file. The work is D's tree alone (`supabase/`, and `tests/auth/` where a fixture stands beside the seed), and the developer keeps to it.*
**Status:** Approved, 2026-12-01. *Was:* Drafted, 2026-12-01, by the coordinator.
**Approved by:** sr-talbot, 2026-12-01, as drafted, in session ("Approve as drafted"); recorded by the coordinator. At approval the Needs a human items were settled as recommended: A-173 (3) is read as the recommended shape (a second Owner creates the second Store in the seeded Organization; the second Organization has its own Owner, Manager and Store); the seeded values are the table's; the second Owner holds no initials, PIN or assignment. The local-stack and merge-order items stay with their owners.
**Pull request:** [#346](https://github.com/WaxyWaxman/WaxWorks/pull/346) (the order); the build _once opened_
**Register rows:** none directly. This order seeds the **read-only** multi-Store and multi-Organization shapes that A-173 (3) assigns to the seed. The M1 rows that wait on *a fixture the seed lacks* ([register](../../qa/e2e-register.md) M1 view): E-01-T10, T11, T15–T17, T25; M-04-T8, T11, T12, T15, T18, T19, T24, T29, T32; O-01-T2, T10, T13, T16. A-173 (3) splits those rows. A row that only **reads** the shapes uses this seed. A row that **consumes** a principal or a Store's state makes a worker-scoped Organization through the product instead. Sorting the rows between the two is `/qa register`'s job, not this order's.

## Scope

**What A-173 decided.** A-173 (3), ratified 2026-11-30 (`architecture.md:204`), says *"`seed.sql` gains a second Organization and a second Store, each with its own Owner and Manager, and A-170's setup signs them in as further principals"*. Its consequence (4) says *"The seed grows by two Owners and two Managers, and `0060_seed.test.sql` with it."* §9 records the amendment to A-101 (`architecture.md:190`, `:973`).

**What this order builds.** The approver confirms the reading under Needs a human. The Checklist is written to the recommended one. `supabase/seed.sql` gains two shapes, written through the definer functions that already exist (A-101) and no other way.

- **A second Store in the seeded Organization (WaxWorks Dev).**
  - A second Owner is added by the first Owner with `user_add`. They hold no Store, no initials and no PIN, as the first Owner does (M-04 d34).
  - On the second Owner's own personal session, they create the second Store with `store_create`, so the second Store becomes *their* pick (E-01 d43). The first Owner's pick does not move.
  - A second Manager is added to the second Store only, with initials and a PIN.
- **A second Organization.**
  - The fabricated System Administrator calls `organization_create` again, under the `sysadmin` claims of block 1 (A-145).
  - Its Owner creates its Store with `store_create` on their own personal session.
  - A Manager is added to that Store with initials and a PIN.

So the seed adds two Owners, two Managers and two Stores, which matches A-173's consequence (4). **No migration, no function, no contract change.** If a function refuses a seeded value, that is a gap to report, not a value to change quietly (A-101).

**Not this order's to write** (workflow §1). QA does these in a QA pull request after this order merges, under A-173 (1) and (3):
- A-170's setup signing the new principals in (`e2e/fixtures/auth.setup.ts`);
- the templated reads of their seeded ids by name (`e2e/fixtures/stack.ts`);
- the specs and register rows that use them.

**Contract entries:** none consumed or changed.

**Reading list:**
- [M1-seed](M1-seed.md) in full: its 19 Checklist rows and their Evidence. This order repeats rows 1, 2, 5, 7–10, 13, 14, 17 and 19 for the new blocks.
- [M1-seed-2](M1-seed-2.md) row 1 (the fixed System Administrator id this order reuses).
- `architecture.md`: A-101 (`:190`), A-110 (`:212`), A-142, A-145, A-165, A-170 (`:201`), A-173 (`:204`), and §9 `:973`.
- [E-01](../../flows/E-01-authenticate.md) d36 and d43 (`:164`).
- [O-01](../../flows/O-01-administer-the-organization.md) d2 and d18 (`:86`).
- [M-04](../../flows/M-04-manage-users.md) d27, d34, d35 (`:186`, `:193-194`).
- `supabase/seed.sql` in full, `supabase/tests/0060_seed.test.sql` in full, `tests/seed.test.ts`.
- [conventions](../conventions.md)' seed paragraph.

**`_TBD_` conventions this order hits:** none.

## Checklist

_Derived by the coordinator from A-173 (3) and its consequence (4), and from A-101 as A-145, A-165 and A-170 amend it, repeating the M1-seed rows that bind each new block. Approved by a human before development starts._

| # | Decision | Binds this order because | Evidence required |
|---|---|---|---|
| 1 | A-173 — _"`seed.sql` gains a second Organization and a second Store, each with its own Owner and Manager"_, with consequence (4): _"The seed grows by two Owners and two Managers, and `0060_seed.test.sql` with it."_ | After `db reset`, the database holds the shapes Scope lists, with the values approved under Needs a human: two Organizations; three Stores, two of them in the seeded Organization; three Owners; three Managers; the seeded Employee unchanged. The second Manager holds the second Store only. Each new Manager holds initials and a PIN. Neither new Owner holds initials, a PIN or an assignment | unit — pgTAP in `0060_seed.test.sql`: one assertion per shape, each found by name (Organization, Store trading name, User display name), never by count alone |
| 2 | A-101 — _"the seed reaches the database through definer functions wherever one exists, and where it cannot, says so in a comment naming the function it stands in for"_ | Every new Organization, User, Store, assignment and PIN is written by `organization_create`, `store_create` or `user_add`. The new blocks contain no `insert`, `update` or `delete`. The only direct insert stays the fabricated System Administrator (A-110) | unit — a `test:repo` or pgTAP test: `seed.sql` contains exactly one `insert into` (the A-110 row) and no `update` or `delete` |
| 3 | A-145 — _"The seed creates its Organization and first Owner through `organization_create`, run with `request.jwt.claims` set to the fabricated System Administrator's `sysadmin` principal"_ | The second Organization and its Owner are created the same way, under the same `sysadmin` claims and the same fixed actor | unit — pgTAP: the second Organization's creation entry names the fabricated System Administrator as actor |
| 4 | A-101 — _"The seed runs as a session the functions accept, setting the claims `auth.org_id()` / `auth.store_id()` / `auth.principal()` read before each block — so the seed is also the one place the claim shape is exercised without Supabase Auth, and a change to A-87's hook breaks the seed first."_ (`authz.*` since A-124) | Before each new block, the seed sets `request.jwt.claims` to the shape A-87's hook issues for the principal that block runs as: `sysadmin`; an Owner's personal session with no Store; the same with the Store they just created as `store_id`. Each block's claims literal is tied to the hook's output, as M1-seed row 17 ties block 1's | unit — `tests/seed.test.ts`: each new block's literal equals the pgTAP literal, key for key; pgTAP: the access-token hook, fed each new principal's event, issues the claims that block sets |
| 5 | A-101 — _"the **Auth half** of anything A-91 covers, an admin API call the seed cannot make, so a seeded store account and invited Owner have `auth_user_id` null"_, as A-170 amends it (the e2e setup does the Auth half on the local stack, never the seed) | No Auth user is created, no invite or link is sent, and `auth_user_link` is not called. Every new User's and Store's `auth_user_id` is null | unit — pgTAP: no `users` or `stores` row of either seeded Organization has an `auth_user_id`; no row in `auth.users` |
| 6 | E-01 decision 43 — _"On a personal session, the Store an Owner creates becomes their pick every time — whether or not they already held one."_, with d36 | The second Store is created on the **second Owner's** personal session, so their pick becomes the second Store. **The first Owner's pick stays the first Store**, because the first Owner is a shared principal (A-170 consequence 4). The second Organization's Owner's pick becomes that Organization's Store | unit — pgTAP: each Owner's `selected_store_id` by name; the first Owner's is unchanged |
| 7 | O-01 decision 18 — _"`store_create` … refuse[s] — before writing anything — a store account email already held inside the Organization: by any of its people … or by another of its Stores"_ | The new addresses are distinct, trimmed and case-folded inside each Organization, across its people and its Stores' accounts. Every address is under `.test` (M1-seed). Otherwise `store_create` refuses and `db reset` fails | integration — `supabase db reset` completes; unit — pgTAP: no two addresses in either Organization are equal after trim and case-fold |
| 8 | M-04 decision 27 — _"A User belongs to the Organization and is assigned to one or more of its Stores."_ — with d34 (_"A User may hold no initials while they hold no Store; assignment requires them"_) and d35 (_"Every Manager and Owner who holds a Store holds a PIN"_) | Each new Manager is added by their Organization's Owner on a personal session, with initials and a PIN, assigned to one Store. Each new Owner is added or created holding no Store, with no initials and no PIN. Initials and PINs do not clash on any Store (A-119) | unit — pgTAP: each new Manager's assignment, initials and PIN set; each new Owner holds none |
| 9 | A-142 — the Store ID is minted by one global sequence and _"written by no function"_ | The seed's Stores take 1000001, 1000002 and 1000003, in the seed's order. Any test that expects the sequence's *next* value after the seed (M1-seed row 14) is moved on without weakening it | unit — pgTAP: the three Store IDs by trading name; row 10's suites green |
| 10 | A-101 — _"a definer function that refuses a seeded value fails `db reset` for every developer at once — intended"_, with M1-seed row 13 (existing tests _"adjusted to stand beside the seed **without weakening what it asserts**"_) | Every pgTAP file and `test:auth` fixture that assumed one seeded Organization, Store or Owner (a count, a sequence value, `0060`'s *the* Organization, `0041`'s snapshot of the seeded Organizations' logs) stands beside the new rows without weakening what it asserts. Each adjustment is listed in the Evidence | integration — `supabase db reset`, then `supabase test db` and `test:auth` green, quoted, with every touched test named |
| 11 | A-165 — _"The seed refuses, before writing anything, when the database already holds any `organizations` row, any `system_administrators` row, or a Vault secret named `pin_pepper`"_ | The refusal stays the first statement and is unchanged. The new blocks come after it and inside the same one-statement `do` block, so a refusal or any failure writes nothing | unit — pgTAP or `test:repo`: the existing refusal tests still pass unchanged; the new blocks sit inside the single `do` block |

## Evidence

_Written by the developer. One row per Checklist row, in the same order._

| # | State | Test (name and `file:line`) | Run output | Note |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |
| 6 | | | | |
| 7 | | | | |
| 8 | | | | |
| 9 | | | | |
| 10 | | | | |
| 11 | | | | |

## Findings

| # | Reviewer | Decision cited | `file:line` | Finding | Severity | Developer |
|---|---|---|---|---|---|---|
| | | | | | | |

## Verdict

_Not yet._

### Needs a human

- **The reading of A-173 (3).** It says *"a second Organization and a second Store, each with its own Owner and Manager"*.
  - *Recommended* (the Checklist is written to it): the second Store sits in the seeded Organization, with a second Owner who creates it, and the second Organization has its own Owner, Manager and Store. That adds two Owners and two Managers, as consequence (4) says, and seeds both shapes A-173's *Why* names: *two Stores in one Organization, a second Organization*.
  - The alternative: the first Owner creates the second Store, and the seed moves their pick back with `session_select_store`. That adds one Owner, not two, which contradicts consequence (4), and it puts the shared first Owner's pick history into the seed.

  Owner: the approver. *Approved 2026-12-01 by sr-talbot, as recommended.*
- **The seeded values.** All under `.test`, none able to receive mail. *Approved 2026-12-01 by sr-talbot, as recommended.*

  | Shape | Name | Email | Initials | PIN |
  |---|---|---|---|---|
  | Second Owner, WaxWorks Dev | Dev Owner Two | `owner2@seed.waxworks.test` | — | — |
  | Second Store, WaxWorks Dev | Seed Records Annex | store account `store2@seed.waxworks.test` | | |
  | Second Manager, Seed Records Annex only | Dev Manager Two | `manager2@seed.waxworks.test` | `DT` | `2345` |
  | Second Organization | WaxWorks Other | | | |
  | Its Owner | Other Owner | `owner@other.waxworks.test` | — | — |
  | Its Store | Other Records | store account `store@other.waxworks.test` | | |
  | Its Manager | Other Manager | `manager@other.waxworks.test` | `OM` | `3456` |

  The PINs are distinct from the seeded Manager's `1234`, so a spec that types one cannot reach another principal's Store by accident. A seeded PIN is a known credential, which is acceptable only because production is never seeded (A-109).
- **The second Owner's assignment.** As recommended, the second Owner creates the second Store but holds no assignment, initials or PIN, as the first Owner does today. If a read-only row needs an Owner **at the till** of the second Store, the Owner needs initials and a PIN (M-04 d35). That is a change to this row before approval, not a choice for the developer. Owner: the approver, with `/qa`. *Settled 2026-12-01 by sr-talbot: none, as recommended.*
- **Local stacks.** A database seeded before this order keeps its old rows until `supabase db reset`, because the seed refuses an existing Organization (A-165). The shared stack `qa-agent-playwright-13fffc` belongs to its owner to reset; no agent resets it. Until it is reset, a spec using the new principals fails there. Owner: the shared stack's owner.
- **Merge order with QA.** A-170's setup signs in only the principals it lists, so this order alone breaks no e2e run. QA's change (the new principals, their stored sign-ins, the templated id reads) follows after it merges. Owner: `/qa`.
