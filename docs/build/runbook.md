# Wax Works — production runbook

**Maintained by:** whoever performs a step, in the same change as the step.
**Decided by:** [architecture](../architecture.md) A-116; the steps themselves are A-109, A-110, A-115, A-116 and S-01 d6.

Every act done **by hand** against production — a dashboard setting, a row
written in the SQL editor, an environment variable — is recorded here: what,
who, when, and the decision behind it. **Never a secret's value.** A setting
that is not in this file is a setting nobody can show was made.

Production is one Supabase project, `udrtvdlmoaqsgzxobwwq` (`ca-central-1`,
Postgres 17, free plan), and one Vercel project, `pressers/wax-works`, serving
`https://wax-works.vercel.app` (A-109).

---

## 1. Done

| Step | Decision | Done by | Date | Evidence |
|---|---|---|---|---|
| Passkeys turned on for the project (Authentication) | E-01 d33, S-01 d7 | sr-talbot | 2026-10-13 | reported by sr-talbot in session; not checked from the repository |
| Invite and reset templates given a real body in the dashboard — subjects *WaxWorks - Let's get you set-up* and *WaxWorks - Let's get you back in*. **The dashboard copies must match `supabase/templates/invite.html` and `recovery.html`** (loaded by `config.toml` for local and CI); change both in the same pull request. *From [M1-e2e-sign-in](orders/M1-e2e-sign-in.md) (A-170) the repository copies are ahead of the dashboard — reworded for a passkey and linking to `/auth/confirm` — until §2's two template rows are done by hand* | A-116 | sr-talbot | 2026-10-13 | text pasted from the dashboard into the repository files |
| Site URL `https://wax-works.vercel.app`; redirect URLs `https://wax-works.vercel.app/**` only, `localhost` removed | A-116 | sr-talbot | 2026-10-13 | second test invite's `redirect_to` = `https://wax-works.vercel.app`; both test users deleted |
| `mail.waxworks.store` verified in Resend — DKIM TXT `resend._domainkey.mail`, MX and SPF under `send.mail`; DMARC `p=none` at `_dmarc.waxworks.store` | A-116 | sr-talbot | 2026-10-13 | Resend: verified; public DNS checked |
| Custom SMTP on: Supabase's Resend integration, sender `mail.waxworks.store` | A-116 | sr-talbot | 2026-10-13 | test invite to sr-talbot's own address **arrived — in the spam folder** (new domain; default one-line template; link to `supabase.co`) |
| Domain `waxworks.store` bought in the Pressers Vercel team; DNS on Vercel. **Auto-renew was off at purchase** — expires 2027-10-13; renewal quoted at $44 | A-116 | sr-talbot | 2026-10-13 | Vercel domains list |
| Production project created; the integration's Sep 20 project and its 17 variables removed | A-109 | sr-talbot | 2026-10-13 | M0 order, row 13 Evidence |
| M0's two migrations applied (`supabase db push`, no seed) | A-101, A-109 | sr-talbot | 2026-10-13 | `supabase migration list`: both Local and Remote |
| Public sign-up off | A-91 | sr-talbot | 2026-10-13 | dashboard; not readable from the repository |
| `app` in the exposed schemas | A-105 | sr-talbot | 2026-10-13 | dashboard |
| Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (Sensitive), Production only; Shared tab empty | A-109 | sr-talbot | 2026-10-13 | variables page screenshot, in session |
| Vercel: Framework Preset Next.js, Root Directory `apps/web`, Node 24.x | M0 finding 40 | sr-talbot | 2026-10-13 | `https://wax-works.vercel.app/` → `200` |

## 2. Before the first real shop data

In order where order matters. Tick by moving the row to §1.

| Step | Decision | When | Notes |
|---|---|---|---|
| Auto-renew turned on for `waxworks.store` | A-116 | before 2027-10-13 | A lapsed domain stops every invite and reset |
| **Invite and recovery templates reworded** — *create your passkey*, not *choose your own password*; dashboard and `supabase/templates/` together | E-01 d33 | before the first real Owner is invited | The current text promises a password that no longer exists. **The repository half is done by [M1-e2e-sign-in](orders/M1-e2e-sign-in.md)**: paste `supabase/templates/invite.html` and `recovery.html` into the dashboard's *Invite user* and *Reset password* templates |
| Auth links point at the product's own origin — invite: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`; recovery: `…&type=recovery` — not `supabase.co` | A-116, A-170 | with M1's accept-invite route (E-01 order) | Sender and link domains then match. **The repository half is done by [M1-e2e-sign-in](orders/M1-e2e-sign-in.md)**; the dashboard templates take the same links (the row above). The link's destination is then the dashboard **Site URL**, not the `redirectTo` a Server Action passes — check it has **no trailing slash** (else `//auth/confirm`), and a later move to the `waxworks.store` origin is a Site URL change (with the WebAuthn RP), not a code change |
| Access-token lifetime confirmed at 3600 s | A-116 | any time | Supabase's default |
| **Email provider on, sign-up off** — Authentication → Sign In / Providers: *Enable Email provider* **on** (a store account signs in by email and password, E-01 d24), *Allow new users to sign up* **off** (A-91). Two separate switches in the dashboard | A-91 (amended 2026-10-31) | before the first store account signs in | Locally the CLI ties email login to `[auth.email] enable_signup`; production does not |
| **Production's email link lifetime at most 24 hours** (Authentication → Email: OTP / link expiry), so an issued link never outlives the enrolment window | A-131 | before the first real Owner is invited | Local `otp_expiry` is 3600 s |
| `store_create`'s body carries the first shop's values — Alberta, CAD, fiscal year end March 31, 80mm, M-06's defaults otherwise; tax group *Alberta* / *AB*; CAD and USD; price ending .99; eleven tenders, all active, plus the system's Cash rounding; USD at 1.3; drawer opens on every Sale; store details for Hot Wax, 114 10 St NW, Calgary | A-112 | in the M1 **D** order (M1 tables), and M2's for the tax tables | Values answered 2026-10-13 and extended 2026-11-14 (`architecture.md` §11); every shop value answered |
| **Production's PostgREST `db-tx-end` is `commit`** — no client override. PostgREST reads it from three places, and all three are checked: (1) the project's API settings in the dashboard, if exposed; (2) in-database configuration (on by default, `db-config`): `select r.rolname, s.setconfig from pg_db_role_setting s join pg_roles r on r.oid = s.setrole where r.rolname = 'authenticator';` — no `pgrst.db_tx_end` entry, or `commit`; (3) a pre-config function: `db-pre-config` names one if set — check `authenticator`'s settings above for `pgrst.db_pre_config`, and if present read that function for `db_tx_end`. Record what each returned. Where a source is not readable, record that it was looked for and not found — never that it was read | A-133 | before `supabase db push`, and after any PostgREST upgrade | With an override allowed, `Prefer: tx=rollback` discards a wrong PIN's refusal row and a correct PIN names its holder untraced (shown 2026-10-31, E-01 D order finding 49). `db-tx-end` is not reloadable: a change takes effect at PostgREST's next restart, so a value found in (2) or (3) may not be live yet — and will be |
| **Emptiness check** — in the SQL editor, three separate statements: `select count(*) from public.organizations;`, `select count(*) from public.system_administrators;`, `select count(*) from vault.secrets where name = 'pin_pepper';` — each `0`, recorded with who and when | A-174 | immediately before M1's push | If any is not `0`, stop: production is not the database the push expects. A table M1 has not yet created answers *relation does not exist*, which also passes — that is why they are run separately, so the Vault count is still read |
| M1's migrations applied (`supabase db push`, no seed) | A-101, A-109, A-174 | when M1 merges, straight after the emptiness check | **Never** push with the seed included, and never reset the linked project: A-174 names both commands, which `tests/seed.test.ts` keeps out of this file |
| `pin_pepper` created: `select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'pin_pepper');` | A-115, A-174 | **the next act after M1's push** — before the hook and anything else | The seed refuses a database holding it (A-165), so this closes the window a mistaken seed could use. Record who and when — never the value |
| Access-token hook enabled | A-87, A-116 | after the M1 migration that creates the hook | Without it every write is refused (A-40) |
| **Two System Administrators** — sr-talbot and gimpymatey (A-110 as amended 2026-12-01; WaxyWaxman is not one) — each distinct from any Owner account they hold. **For each, in this order, one entry per person:** (1) send Supabase's invite to the new address (`auth.admin.inviteUserByEmail`, or the dashboard's *Invite user*), which creates the Auth user and sends the enrolment link (A-147); (2) check its id is linked to no `users`, `stores` or `system_administrators` row (A-132); (3) write its `system_administrators` row, active, with `enrolment_open_until = now() + interval '1 hour'` (A-131; one hour by A-143, opened while the person is present) — the column lives on the row, so the row comes first; (4) the person opens the invite link within the window on the product's accept page and registers a passkey there (A-147; the write-back is not called — A-143); (5) **at once**, clear the window: `update system_administrators set enrolment_open_until = null where auth_user_id = '…'` (A-134); (6) list the Auth user's passkeys (`GET /auth/v1/admin/users/{id}/passkeys`, secret key) and confirm the count equals **the windows this person's entries have opened** — one more means a mailbox was used while a window was open: remove it and investigate. Record who did steps 3, 5 and 6 and when. **A further passkey** (A-147): a new entry repeating (3), (5) and (6). **A lost account** is not recovered: set the row inactive (A-110) and begin again at (1) with a new Auth user. **Before the first entry, confirm, not assume** (A-147): the invite template's link (`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`, A-170) and the Site URL land the link on the accept page as an enrolment session the hook admits; and the project's passkeys-per-user cap admits at least two | A-110, A-131, A-132, A-134, A-143, A-147, S-01 d7, d13 | after M1's migrations are pushed | Enrolling does not close the window; until step 5, that mailbox can mint a second `sysadmin` passkey. Clearing it does not remove one already minted — step 6 is the check |

## 3. Before M6

| Step | Decision | Notes |
|---|---|---|
| Upgrade to a paid Supabase plan; verify a backup restores | A-109 (amended 2026-10-13) | Until then real data has **no backup** |
| Re-verify every row of §1 and §2 against the dashboards | §11, conventions §2.1 | Settings drift silently |

## 4. When it happens

Acts done by hand in answer to an event, not once. Each time one is done, add a
row to §1 with the date and the evidence.

| Event | Decision | What to do |
|---|---|---|
| **An orphan Auth user** — a Server Action's write-back failed twice with no refusal, and the log shows the act and step `link` — class `rpc_failed`, or a refusal key's class when the retry was refused by another key; or a deletion under (2) itself failed, step `cleanup` (A-93: the log names no Store, person or address) | A-169 (3) | The log names nobody, so the orphan is found by address: the Owner or System Administrator reports the screen's *could not confirm*, with the Store or person and the email. In Authentication → Users, search that email. **Delete it only if no `users.auth_user_id` and no `stores.auth_user_id` holds its id** (check in the SQL editor first — A-169 forbids deleting a held identity); if one does, the write-back committed and nothing is to be cleared. After deleting, the Owner resets the store account from the Stores list, which creates it afresh. **A person's orphan is not deleted**: it is the invite's own unconfirmed Auth user, and Re-send invite reaches it and links it (A-169 (1)). Never record the address here |
