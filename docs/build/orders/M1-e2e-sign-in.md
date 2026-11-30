# Work order — M1 end-to-end sign-in, the database half (D)

**Flow:** none — [architecture](../../architecture.md) A-170 serves every end-to-end row and belongs to no flow. Its rows cite A-170, the decisions it amends, and the flow decision behind the email text.
**Milestone / track:** M1 / D. *The lane hook reads a track only from an `<ID>-<D|U>-M<n>.md` name, so for this file it enforces none, as for M1-seed; the work is `supabase/` and `tests/auth/` alone, and the developer keeps to it.*
**Status:** Approved — 2026-11-29 by sr-talbot. *Was:* Drafted — 2026-11-29 by the coordinator, from `main` at the merge of #328 (A-170).
**Approved by:** sr-talbot, 2026-11-29 — in session, as drafted; recorded by the coordinator. **At approval:** row 5's figure is **100 per hour**; row 6 is **kept**; the `e2e/fixtures/` setup and the end-to-end CI job are **QA's, in one pull request**, with sr-talbot's approval of the `.github/` change recorded in it.
**Pull request:** _once opened_
**Register rows:** none directly. This order and the QA setup after it (Needs a human) clear `/qa ready M1`'s check 5 for the M1 rows whose Needs name a store session, a Manager, an Owner or a System Administrator. The mail rows **M-04-T13** and **S-01-T2** also need rows 3–5.

## Scope

**The database-side half of A-170**: what `supabase/` must hold before an end-to-end setup can sign the seeded principals in through the product. Four parts:
- the seed opens an enrolment window on the fabricated System Administrator row;
- the local Auth email templates link to the product's accept page;
- the local `site_url` and redirect allow-list match the WebAuthn origin;
- the local email rate limit leaves room for a suite.

**Out of scope:**
- **The global setup in `e2e/fixtures/`.** That is QA's lane (workflow §1; `e2e/` is protected from the developer).
- **The end-to-end CI job.** `.github/` is protected from the developer.
- **Production's dashboard copies of the templates**, which remain [runbook](../runbook.md) §2's to do by hand (A-116).
- **Any migration, function or contract change.**

**Verified before drafting** (2026-11-29, by the coordinator, on the local stack): Auth's admin `POST /auth/v1/admin/users` accepts a chosen `id`. A throwaway user was created with `00000000-0000-0000-5eed-0000000000ff` and answered with that id, then deleted (`delete 200`). So A-170 (3) — the setup creates the System Administrator's Auth user with the fabricated `auth_user_id` — is possible, and no row here is `Blocked` on it.

**Contract entries:** none consumed or changed.

**Reading list:**
- `architecture.md`:
  - A-170 (§2.7, after A-165);
  - A-110 and A-134 as A-170 amends them;
  - A-131 (the enrolment window), A-143 (a System Administrator's enrolment: no write-back), A-101 and A-165 (the seed and its refusal), A-116 (Auth links on the product's origin);
  - the §9 rows for A-170.
- `supabase/seed.sql` (the one `do` block; the fabricated row at `:78–83`).
- The hook's System Administrator path: `20261031030400_correct_authz_access_token_hook.sql:40–50`.
- `supabase/config.toml`: `[auth]` `site_url` and `additional_redirect_urls` at `:164`, `:168`; `[auth.webauthn]` at `:208–211`; `[auth.rate_limit]` at `:213–215`; `[local_smtp]` at `:110–111`; the templates at `:267–275`.
- `supabase/templates/invite.html` and `recovery.html`.
- The accept page `apps/web/app/(auth)/auth/confirm/page.tsx:1–12` (it reads `token_hash` and `type`; `LINK_TYPES` in `apps/web/lib/auth/port.ts:19`) — read, not edited.
- [E-01](../../flows/E-01-authenticate.md) d33.
- `tests/seed.test.ts` and `supabase/tests/0060_seed.test.sql` (M1-seed's tests, which must stay green).

## Checklist

_Derived by the coordinator from A-170 and the decisions it amends. Approved by a human before development starts._

| # | Decision | Binds this track because | Evidence required |
|---|---|---|---|
| 1 | A-170 (3) — _"the seed opens a 24-hour enrolment window on the fabricated row (amending A-110 and A-134 for that row only)"_; A-110 as amended — _"the seed's fabricated row carries a 24-hour enrolment window, so end-to-end runs can enrol a passkey for it"_ | `seed.sql`'s fabricated `system_administrators` row gets `enrolment_open_until = now() + interval '24 hours'`, written inside the one `do` block after A-165's refusal and with a comment naming A-170. The hook then issues an enrolment session for it inside the window (A-131; hook `:44–50`) | unit — pgTAP in `0060`: the fabricated row's window is after `now()` and no later than `now() + 24 hours`. `tests/seed.test.ts`: the write sits inside the one `do` block, after the refusal, preceded by a comment naming A-170 (M1-seed rows 11, 15 stay green) |
| 2 | A-101 as A-170 amends it — _"for end-to-end runs the Auth half is done by `e2e/fixtures/` … never by the seed, which is unchanged except for the fabricated row's window"_ | The seed still creates no Auth user, calls no admin API and leaves every `auth_user_id` it writes null. M1-seed row 7 stands as written | unit — the existing `0060` *no row in `auth.users`* and `tests/seed.test.ts` *no Auth write* assertions stay green, unchanged |
| 3 | A-170 — _"the Auth email templates link to the product's own `/auth/confirm?token_hash=…&type=…`"_; A-116 — Auth links on the product's own origin ([runbook](../runbook.md) §2, *"`{{ .SiteURL }}/auth/confirm?token_hash=…`"*) | `invite.html` links to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`, and `recovery.html` to `…&type=recovery` (the accept page's `LINK_TYPES`), replacing `{{ .ConfirmationURL }}` | unit — `test:repo` reads both templates: each holds exactly that link and no `ConfirmationURL`. integration — on a stack running its mail container, an invite sent through Auth (as `inviteUserByEmail` sends it) is delivered with a link whose path is `/auth/confirm` and whose query carries `token_hash` and `type=invite`, read from the mail container's API |
| 4 | A-170 — _"the local `site_url` and redirect allow-list are aligned with `http://localhost:3000`"_, with `[auth.webauthn]` `rp_origins = ["http://localhost:3000"]` | `config.toml` `site_url = "http://localhost:3000"`; `additional_redirect_urls` allows `http://localhost:3000/**`. Without this, a delivered link lands on `127.0.0.1`, where the passkey's RP `localhost` cannot be used | unit — `test:repo` reads `config.toml`: `site_url`'s origin equals `rp_origins[0]`, and the allow-list admits it. integration — row 3's delivered link has origin `http://localhost:3000` |
| 5 | A-170 — _"The e2e stack runs the local mail container, and a row that drives a product act sending email reads the delivered message from it"_ | `[local_smtp] enabled = true` stays. `[auth.rate_limit] email_sent` is raised to the figure approved under Needs a human, so a suite's invites are not refused — local and CI only, since production's limit is the dashboard's | unit — `test:repo` reads `email_sent` = the approved figure. integration — more than two invites sent within the hour on a stack with the mail container all deliver. If the limit turns out not to apply to local SMTP (`config.toml:214`'s comment), the row still sets the figure and records the observation |
| 6 | E-01 d33 — _"A Manager or Owner signs in to a personal session with a passkey and no password, and nothing else. The passkey is created when they accept their invitation."_ With [runbook](../runbook.md) §2 — _"Invite and recovery templates reworded — create your passkey, not choose your own password; dashboard and `supabase/templates/` together"_ | **Doubt, for the approver:** A-170 asks only for the link. But the same two files promise *"choose your own password"*, which d33 retired, and the runbook names `supabase/templates/` as the repository half. The rewording is listed here so it lands in the same change; strike it to leave the text for later | unit — `test:repo`: neither template contains *password*; each names a passkey. The dashboard half stays a runbook row |

## Evidence

_Filled in by the developer. One row per Checklist row. A `Done` quotes run output; a `Deferred` names an owner and where it is recorded._

| # | State | Test | Output | Notes |
|---|---|---|---|---|

## Findings

_Written by reviewers (`qa-reviewer`, `architect`, `/code-review`). The developer
marks each `fixed` or `disputed`; nothing here is deleted._

| # | Reviewer | Decision cited | `file:line` | Finding | Severity | Developer |
|---|---|---|---|---|---|---|

## Verdict

_Pending — coordinator, date_

### Needs a human

_Raised by the coordinator at drafting, 2026-11-29._

- ~~**Row 5's figure.**~~ — **settled 2026-11-29 by sr-talbot: 100 per hour.** *Was:* A-170 raises `email_sent` without naming a number, and sr-talbot's answer said only that it is raised. **Recommended: 100 per hour** — above any suite M1–M4 can send, and still a ceiling that would catch a runaway loop locally. _Status: recommended, not yet ratified._
- ~~**Row 6, strike or keep.**~~ — **settled 2026-11-29 by sr-talbot: kept.** *Was:* **Recommended: keep.** The text is the same two files, d33 decided it, and the first real invite is otherwise a password promise.
- **Who builds the rest of A-170** — **settled 2026-11-29 by sr-talbot: QA, (a) and (b) in one pull request, the `.github/` approval recorded in it.** *Was:* once this order lands:
  - **(a) The global setup in `e2e/fixtures/`.** Storage state and the `e2e/.auth/` git-ignore go with it. QA writes `e2e/` (workflow §1), so this is `/qa automate`'s first change, reviewed like an order.
  - **(b) The end-to-end CI job**, starting Supabase **with** its mail container (A-97 as amended), and the A-10 mis-citation at `build-check.yml:80`. `.github/` is outside every role's lane in workflow §1 except by hand; past CI edits landed in sr-talbot's own pull requests (#176, #177, #221).

  **Recommended:** QA writes (a) and (b) in one pull request, with sr-talbot's approval of the `.github/` change recorded in it. _Status: recommended, not yet ratified._
- **The `-x` list developers start Supabase with locally** (conventions §1's *Start local Supabase* row) is undocumented. It excludes the mail container, so it must change for an e2e stack. **Recommended:** the coordinator records both commands in conventions §1 with (b).

*Approving this fixes the scope — anything not on the Checklist is out.*
