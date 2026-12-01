# Wax Works — build status

**Maintained by:** the coordinator, from merged pull requests. Read by `/qa ready`.

One row per [architecture](../architecture.md) §8 milestone and track. A row is
filled in only when the pull request that lands it is **merged** — never from a
branch, never from a conversation. "Both landed" is what makes a milestone's
register rows eligible for `Automated` ([workflow](workflow.md) §3 step 7).

| Milestone | Track | Work orders | Landed in | Contract commit | Both landed |
|---|---|---|---|---|---|
| M0 Foundation | joint | [M0-foundation](orders/M0-foundation.md) — `Accepted` 2026-10-13 | [#176](https://github.com/WaxyWaxman/WaxWorks/pull/176), [#177](https://github.com/WaxyWaxman/WaxWorks/pull/177), [#180](https://github.com/WaxyWaxman/WaxWorks/pull/180), [#182](https://github.com/WaxyWaxman/WaxWorks/pull/182); verdict [#188](https://github.com/WaxyWaxman/WaxWorks/pull/188) | `98d3efd` (#180) — the last change to `packages/contracts` | 2026-10-13 — one joint track; row 13 `Deferred` |
| M1 Tenancy and identity | D | [E-01-D-M1](orders/E-01-D-M1.md) — `Accepted` 2026-10-31; [M-04-D-M1](orders/M-04-D-M1.md) — `Accepted` 2026-11-03; [S-01-D-M1](orders/S-01-D-M1.md) — `Accepted` 2026-11-15; [O-01-D-M1](orders/O-01-D-M1.md) — `Accepted` 2026-11-28; [M1-seed](orders/M1-seed.md) — `Accepted` 2026-11-29; [M1-e2e-sign-in](orders/M1-e2e-sign-in.md) — `Accepted` 2026-11-30 (A-170's database half); [M1-seed-2](orders/M1-seed-2.md) — `Accepted` 2026-12-01 (the seeded System Administrator id is RFC-form); [M1-seed-3](orders/M1-seed-3.md) — `Accepted` 2026-12-01 (A-173's second Organization and Store) | E-01 D: [#221](https://github.com/WaxyWaxman/WaxWorks/pull/221), [#225](https://github.com/WaxyWaxman/WaxWorks/pull/225), [#230](https://github.com/WaxyWaxman/WaxWorks/pull/230); verdict [#231](https://github.com/WaxyWaxman/WaxWorks/pull/231). M-04 D: [#237](https://github.com/WaxyWaxman/WaxWorks/pull/237), [#241](https://github.com/WaxyWaxman/WaxWorks/pull/241), [#248](https://github.com/WaxyWaxman/WaxWorks/pull/248), [#251](https://github.com/WaxyWaxman/WaxWorks/pull/251), [#254](https://github.com/WaxyWaxman/WaxWorks/pull/254); verdict [#255](https://github.com/WaxyWaxman/WaxWorks/pull/255). S-01 D: [#262](https://github.com/WaxyWaxman/WaxWorks/pull/262), [#267](https://github.com/WaxyWaxman/WaxWorks/pull/267), [#271](https://github.com/WaxyWaxman/WaxWorks/pull/271), [#275](https://github.com/WaxyWaxman/WaxWorks/pull/275) (pass 4 and the verdict). O-01 D: [#307](https://github.com/WaxyWaxman/WaxWorks/pull/307) (built against `67c86ad`, contract `03b3151`); verdict in this order's acceptance pull request. M1 seed: [#310](https://github.com/WaxyWaxman/WaxWorks/pull/310), rework [#315](https://github.com/WaxyWaxman/WaxWorks/pull/315) (A-165 ratified in review); verdict in its acceptance pull request. M1 e2e sign-in: [#330](https://github.com/WaxyWaxman/WaxWorks/pull/330), rework [#333](https://github.com/WaxyWaxman/WaxWorks/pull/333) (A-171 ratified in review); verdict in its acceptance pull request. M1 seed-2: [#342](https://github.com/WaxyWaxman/WaxWorks/pull/342) (`9de36fa`, with QA's `stack.ts` commit bundled); verdict in its acceptance pull request. M1 seed-3: [#347](https://github.com/WaxyWaxman/WaxWorks/pull/347) (`489ce12`), docs [#348](https://github.com/WaxyWaxman/WaxWorks/pull/348); verdict in its acceptance pull request | E-01 D built against `19a49ed` (#208); the M1 contract change `5ea9522` (#235) came after it, so its register rows are `Stale` until re-read. M-04 D built against `5ea9522` and the contract changes [#240](https://github.com/WaxyWaxman/WaxWorks/pull/240), [#245](https://github.com/WaxyWaxman/WaxWorks/pull/245), [#250](https://github.com/WaxyWaxman/WaxWorks/pull/250) (d61), [#253](https://github.com/WaxyWaxman/WaxWorks/pull/253) (d62) — the fake at `0c1c173`. S-01 D built against `ce1e723` (#260) and the contract changes [#265](https://github.com/WaxyWaxman/WaxWorks/pull/265), [#269](https://github.com/WaxyWaxman/WaxWorks/pull/269), [#272](https://github.com/WaxyWaxman/WaxWorks/pull/272) — the fake at `1009b86`. M1 seed: no contract change. M1-contracts-4 ([order](orders/M1-contracts-4.md), joint, `Accepted` 2026-12-01): [#341](https://github.com/WaxyWaxman/WaxWorks/pull/341), contract commit `7da8fe3`. Every id field parses with `z.guid()`, and nothing narrows. It came after every order above was built | **2026-11-29** — M-04-U-M1 ([#325](https://github.com/WaxyWaxman/WaxWorks/pull/325), [#326](https://github.com/WaxyWaxman/WaxWorks/pull/326)) and M1-seed's acceptance; `/qa ready M1` may run |
| M1 Tenancy and identity | U | [E-01-U-M1](orders/E-01-U-M1.md) — `Accepted` 2026-11-29; [M-04-U-M1](orders/M-04-U-M1.md) — `Accepted` 2026-11-29 | E-01 U: [#318](https://github.com/WaxyWaxman/WaxWorks/pull/318) (three fix passes; A-166 ratified in review); verdict in its acceptance pull request. M-04 U: [#322](https://github.com/WaxyWaxman/WaxWorks/pull/322) (fix passes 1–2), [#325](https://github.com/WaxyWaxman/WaxWorks/pull/325) (fix pass 3); A-167–A-169 and M-04 d65 ratified in review ([#323](https://github.com/WaxyWaxman/WaxWorks/pull/323), [#324](https://github.com/WaxyWaxman/WaxWorks/pull/324)); verdict in this order's acceptance pull request | E-01 U built against `main` at `9ce141f`; M-04 U against the contract at `5c3defa` (#302) — the last change to `packages/contracts`. No contract change in either. M1-contracts-4 ([order](orders/M1-contracts-4.md), joint, `Accepted` 2026-12-01): [#341](https://github.com/WaxyWaxman/WaxWorks/pull/341), contract commit `7da8fe3`. Every id field parses with `z.guid()`, and nothing narrows. It came after every order above was built | **2026-11-29** — see the D row |
| M2 Catalog and scan | D | | | | |
| M2 Catalog and scan | U | | | | |
| M3 Receiving | D | | | | |
| M3 Receiving | U | | | | |
| M4 Till | D | | | | |
| M4 Till | U | | | | |
| M5 Close, receipts, review | D | | | | |
| M5 Close, receipts, review | U | | | | |
| M6 Hardening | joint | — | | | |
| M7 Payables (A-39) | D | | | | |
| M7 Payables (A-39) | U | | | | |
| M8 The general ledger (A-80) | D | | | | |
| M8 The general ledger (A-80) | U | | | | |

**Columns.** *Work orders* — the `docs/build/orders/` files, each `Accepted`.
*Landed in* — the merged pull request numbers. *Contract commit* — the
`packages/contracts` commit both tracks were built against; a later change to it
sends the milestone's register rows `Stale`. *Both landed* — the date the second
track merged, which is the date `/qa ready` may pass.

Post-v1 milestones (M-02, M-04 Add and Deactivate, M-06 screens, M-07's functions
and screens, the print agent) are added here as rows when §8 places them — not
before. **M-08 was added on 2026-09-18 when A-80 placed it**; A-79 had already
moved [M-07](../flows/M-07-chart-of-accounts.md)'s *tables* forward into M2 and
M3, where A-67 required them, leaving only its functions and screens post-v1.
