# Work order — M1 seed (D)

**Flow:** none — the seed serves every M1 flow and belongs to none ([architecture](../../architecture.md) A-101, A-145). Its rows cite A-n decisions and the flow decisions of the functions it calls.
**Milestone / track:** M1 / D. *The lane hook reads a track only from an `<ID>-<D|U>-M<n>.md` name, so for this file it enforces none, as for M0; the work is D's tree alone — `supabase/` and `tests/auth/` — and the developer keeps to it.*
**Status:** Approved
**Approved by:** sr-talbot, 2026-11-28 — as drafted, in session; recorded by the coordinator. **At approval** the Needs a human items were settled: the recommended seeded values and the unassigned Owner (no initials, no PIN) are the values the Checklist's *approved under Needs a human* means; row 11 reads *an Organization that already exists* as *any Organization*. The sign-in gap and §11's question stay as written, for their owners.
**Pull request:** [#309](https://github.com/WaxyWaxman/WaxWorks/pull/309) (the order); the build's, once opened
**Register rows:** none directly — no register row is a whole flow the seed delivers. The seeded Organization is what local runs of the M1 **U** orders and, at M6, the *seeded trading day* (§8) start from; see Needs a human on signing in to it.

## Scope

`supabase/seed.sql`, which today holds only the fabricated PIN pepper (A-115) — *"M1, E-01 D: fixtures only … no Organization, Store or User is seeded until those functions exist"* (`seed.sql:29–32`). All three writers now exist: `organization_create` (S-01 D, `Accepted` 2026-11-15), `store_create` (O-01 D, `Accepted` 2026-11-28), and `user_add` / `user_set_pin` (M-04 D, `Accepted` 2026-11-03). This order makes the seed write, **through those functions and no other way**, what §7 lists for M1: one Organization, its first Owner, one Store with its store account and the configuration rows `store_create` writes, and Users with their Store assignments and, for Managers, PINs (§7, `architecture.md:592–598`). §7's taxonomy, tax types, cells, Sections, genres and gift-card entry are **M2's** (A-53, A-112) and out of this order.

**What it builds:** the seed file; pgTAP assertions on the seeded state; whatever existing test assumed an empty database, adjusted without weakening what it asserts. **No migration, no function, no contract change** — if a function cannot seed its artifact, that is a gap in the function (A-101), reported as a finding, not worked around.

**Contract entries:** none consumed or changed.

**Reading list:** [conventions](../conventions.md) — the seed paragraph (`conventions.md:135–142`) and §5's refusals; `architecture.md` §7 (`:586–616`); the §2 rows A-101 (`:190`), A-145 (`:239`), A-110 (`:207`), A-115 (`:212`), A-112 (`:209`), A-109 (`:53`), A-142 and A-89; §5.4 on principals and claims; §6's Identity row (`:547`) for the four functions; the four functions' current migrations (`organization_create`: `20261108223527_correct_sysadmin_functions.sql`; `user_add`, `user_set_pin`: the M-04 migrations; `store_create`: `20261129024725_…`); the pgTAP files that already run the **S** functions under fabricated claims (`0041`, `0010:189`) as the pattern. Flows: [S-01](../../flows/S-01-onboard-and-recover-organizations.md) d5, [O-01](../../flows/O-01-administer-the-organization.md) d2 and d18, [E-01](../../flows/E-01-authenticate.md) d36 and d43, [M-04](../../flows/M-04-manage-users.md) d27, d28 and d34. `_TBD_` conventions this order hits: none — `conventions.md` carries none.

## Checklist

_Derived by the coordinator from A-101 as A-110, A-115 and A-145 amend it, and from the decisions of the functions the seed calls. Approved by a human before development starts._

| # | Decision | Binds this track because | Evidence required |
|---|---|---|---|
| 1 | A-101 — _"the seed reaches the database through definer functions wherever one exists, and where it cannot, says so in a comment naming the function it stands in for"_; _"`supabase/seed.sql` calls the definer function (A-4) rather than inserting, so the seed is the first integration test of every function it touches"_ | Every Organization, User, Store, assignment, PIN and configuration row in the seed is written by `organization_create`, `store_create`, `user_add` or `user_set_pin`. The seed holds **no `insert`, `update` or `delete` on a `public` table** except the two exceptions rows 3 and 4 name, each with its comment | unit — a `test:repo` test reading `supabase/seed.sql`: every write statement is a call of an `app.` function or one of the named exceptions, each preceded by a comment naming its decision |
| 2 | A-145 — _"The seed creates its Organization and first Owner through `organization_create`, run with `request.jwt.claims` set to the fabricated System Administrator's `sysadmin` principal, retiring A-101's bootstrap exception for the Organization; the Auth half stays an exception"_ | The seed's first block sets the `sysadmin` claims for the fabricated row (row 3) and calls `organization_create` with the Organization's name and the Owner's name and email (Needs a human). The seed file's header comment, which still describes the retired BOOTSTRAP exception (`seed.sql:12–14`), is rewritten to A-145 | unit — pgTAP on the seeded database: exactly one Organization, active; its `organizations.log` creation entry names the fabricated System Administrator as actor with principal `sysadmin`; exactly one User, role `owner`, active, the approved name and email, no initials (S-01 d5), `auth_user_id` null |
| 3 | A-110 — _"**The seed** writes one fabricated row under A-101's bootstrap exception, with a comment naming this decision, so local and CI can exercise the **S** functions; production never holds it."_ — as A-145 amends it: _"the fabricated row is the actor the seed's `organization_create` runs as"_ | One `system_administrators` row, active, its `auth_user_id` a fixed uuid, inserted directly with a comment naming A-110 — the one insert of a person-like row the seed may make | unit — pgTAP: exactly one `system_administrators` row, active, whose `auth_user_id` is the actor on row 2's log entry |
| 4 | A-115 — _"locally and in CI the seed creates a fixed, fabricated one"_ (the PIN pepper) | Stays as written (`seed.sql:34–39`), and runs **before** any PIN is set (row 10) | unit — pgTAP: `authz.pin_pepper()` returns without raising on the seeded database |
| 5 | A-101 — _"The seed runs as a session the functions accept, setting the claims `auth.org_id()` / `auth.store_id()` / `auth.principal()` read before each block — so the seed is also the one place the claim shape is exercised without Supabase Auth, and a change to A-87's hook breaks the seed first."_ (`authz.*` since A-124) | Before each block the seed sets `request.jwt.claims` to the shape A-87's hook issues for that principal: `sysadmin` (row 2), the Owner's personal session (rows 6, 8, 10), and no other. The claims are cleared at the end of the file | unit — the `test:repo` test of row 1 also asserts each block's `set_config('request.jwt.claims', …)` precedes its calls; integration — `supabase db reset` completes, quoted |
| 6 | A-112 — _"The seed reaches them the same way, by calling `store_create` (A-101)."_ With O-01 decision 2 — _"A new Store is created with a trading name and a store account; the system assigns its Store ID and position; it starts from M-06's defaults with nobody assigned."_ — and A-142 (one global sequence from 1000001) | The seed calls `store_create` on the Owner's personal session with the trading name and store account email approved under Needs a human, and writes no configuration row itself — the Store's settings, tenders, currencies, tax group and `settings_log` rows are `store_create`'s body's | unit — pgTAP: one Store, `store_number` 1000001, position 1, the approved trading name and email, `auth_user_id` null; its `store_settings`, twelve `tender_types`, two `currencies` and one `tax_groups` row present, as O-01-D-M1 rows 17–19 assert for any new Store; `settings_log` rows naming the Owner as actor |
| 7 | A-101 — _"the **Auth half** of anything A-91 covers, an admin API call the seed cannot make, so a seeded store account and invited Owner have `auth_user_id` null, exactly A-91's accepted consequence"_ | No Auth user is created, no invite or link is sent, `auth_user_link` is not called; the Owner's, the Store's and every seeded User's `auth_user_id` is null | unit — pgTAP: no `stores` or `users` row of the seeded Organization has an `auth_user_id`; no row in `auth.users` |
| 8 | E-01 decision 36 — _"An Owner whose Organization has no Store signs in to a personal session with no Store picked and lands on Create Store; the Store they create becomes their pick."_ (with d43) | `store_create` on the Owner's personal session moves the pick (O-01-D-M1 row 23); the seed then sets the Owner's personal-session claims with `store_id` = the new Store for the blocks that follow | unit — pgTAP: the Owner's `selected_store_id` is the seeded Store |
| 9 | O-01 decision 18 — _"`store_create`, and the System Administrator's correction under decision 17, refuse — before writing anything — a store account email already held inside the Organization"_ | The seeded addresses are distinct, trimmed and case-folded, across the Owner, every seeded User and the store account — or `store_create` refuses and `db reset` fails | integration — `supabase db reset` completes (row 5); unit — pgTAP: no two of the seeded Organization's addresses are equal ignoring case |
| 10 | §7 — _"Users with their Store assignments and — for Managers — PINs"_ — written by M-04's functions: `user_add` (M-04 d27 — _"A User belongs to the Organization and is assigned to one or more of its Stores"_; d34 — assignment requires initials) and `user_set_pin` (M-04 d28 as d50 and d51 amend it — _"an Owner's PIN is an Owner's to set, and every PIN is set on a personal session, never at the till"_) | The seed calls `user_add` on the Owner's personal session for each User approved under Needs a human, assigned to the seeded Store, and `user_set_pin` for each Manager, with the approved PIN | unit — pgTAP: each approved User present with role, initials, assignment and `active`; each Manager has a `user_pins` row and every Employee none; integration — pgTAP: `manager_authorize_pin` on a store session of the seeded Store resolves each seeded Manager's PIN to that Manager |
| 11 | A-101 — _"**The seed refuses to run against an Organization that already exists, and production is never seeded**"_ | The seed's first statement raises when any `organizations` row already exists, before writing anything. *Doubt, for the approver:* A-101 says *an Organization that already exists*, and since A-145 the seed's Organization is created by the seed and has no prior claim to compare — this row reads it as *any Organization at all* | integration — run `supabase/seed.sql` a second time against the seeded local database: it raises, quoted, and the row counts of `organizations`, `stores` and `users` are unchanged |
| 12 | A-109 — _"Production … receives the migrations merged to `main` … and **is never seeded** (A-101)"_ | Nothing in the repository applies `seed.sql` to a linked project: no `--include-seed`, no `db push` of the seed, no CI job against production | unit — a `test:repo` test: no file under `.github/`, `package.json` scripts or `docs/build/runbook.md`'s commands pushes the seed to a linked project |
| 13 | A-101 — _"a definer function that refuses a seeded value fails `db reset` for every developer at once — intended"_ | The seeded rows are present when pgTAP and `test:auth` run. Any existing test that assumed an empty database (an Organization count, the Store-number sequence starting at 1000001, a fixture email the seed now holds) is adjusted to stand beside the seed **without weakening what it asserts**; each adjustment is listed in the Evidence | integration — `supabase db reset`, `supabase test db`, `pnpm test:auth`, `pnpm test:repo` all green, quoted; the Evidence names each test touched and why |
| 14 | A-142 — the Store ID is minted by one global sequence and _"written by no function"_ | The seed's Store takes 1000001, so any test that creates a Store expects the sequence's *next* value or restarts it inside its own transaction, as `0051:28` does | unit — covered by row 13's green suites; the Evidence names any test that restarts the sequence |

## Evidence

_Filled in by the developer. One row per Checklist row. A `Done` quotes run output; a `Deferred` names an owner and where it is recorded._

| # | State | Test | Output | Notes |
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
| 12 | | | | |
| 13 | | | | |
| 14 | | | | |

## Findings

_Written by reviewers (`qa-reviewer`, `architect`, `/code-review`). The developer
marks each `fixed` or `disputed`; nothing here is deleted._

| # | Reviewer | Decision cited | `file:line` | Finding | Severity | Developer |
|---|---|---|---|---|---|---|
| | | | | | | |

## Verdict

_Pending — coordinator, date_

### Needs a human

_Raised by the coordinator at drafting, 2026-11-28. Each is a value or a reading the record does not give; none is filled in the Checklist. Approved 2026-11-28 by sr-talbot as drafted — see the header._

- **The seeded values.** No document records them (§7 names the kinds of row, not their contents). The Checklist cites them as *approved under Needs a human*. _Approved 2026-11-28 by sr-talbot with the order:_
  - **The fabricated System Administrator:** name *Seed System Administrator*, a fixed `auth_user_id`.
  - **The Organization:** *WaxWorks Dev*.
  - **The Owner:** *Dev Owner*, `owner@seed.waxworks.test`.
  - **The Store:** trading name *Seed Records*, store account `store@seed.waxworks.test`.
  - **Users:** one Manager (*Dev Manager*, initials `DM`, `manager@seed.waxworks.test`, PIN `1234`) and one Employee (*Dev Employee*, initials `DE`), both assigned to the Store.
  - **Why `.test`:** it is a reserved top-level domain, so no seeded address can ever receive mail.
- **The Owner's own initials, PIN and assignment.** S-01 d5 creates the Owner without initials, and M-04 d34 makes initials a precondition of assignment. _Approved 2026-11-28 by sr-talbot with the order:_ leave the Owner unassigned, with no initials and no PIN, which is how production's first Owner starts. An Owner reaches every Store without an assignment (`authz.store_reachable()`).
- **Row 11's reading** of *an Organization that already exists* as *any Organization*. _Approved 2026-11-28 by sr-talbot._
- **Signing in to the seeded Organization.** Under the Auth half (row 7) no seeded person or store account has an Auth user, so nobody can sign in to the seeded data through Supabase Auth locally. The M1 **U** orders and their end-to-end walks will need a way in: link Auth users in a test fixture, or a local-only script outside the seed. This is not this order's to build. Owner: the M1 **U** orders, with `/architecture` if it touches A-101's Auth half.
- **§11's *How a migration-time write is attributed*** (`architecture.md:1056`; plan §4, *likely moot*). A-145 makes the seeded Organization's log name the fabricated System Administrator, and `store_create` and `user_add` name the seeded Owner. Once this order lands, nothing seeded is unattributed, and the coordinator can close that question at the Verdict.
