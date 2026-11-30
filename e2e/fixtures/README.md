# Fixtures

One helper per register **Needs** entry (A-85), seeding through the actor's
surface or `supabase/seed.sql` — never a direct table write (A-4).
The one exception is A-170's global setup: it does the seed's Auth half through
A-91's admin calls and `auth_user_link` on the local stack, and may read seeded
rows through the local CLI. Its one write is A-171's: the fabricated System
Administrator's `enrolment_open_until`, as `postgres`, on the local stack only.
No row's spec exists yet; `/qa automate` writes the first.

## What is here

| File | What it does |
|---|---|
| `auth.setup.ts` | A-170's setup, run by the `setup` project that `chromium` depends on. Signs in the seeded store account, Owner, Manager and System Administrator through the product's own pages, and saves each session |
| `stack.ts` | The guard, the reads as `postgres`, and A-171's one write (`openSysadminWindow`) |
| `auth-admin.ts` | The Auth half: Auth's admin create, `generate_link` (an invite, not mailed), and `app.auth_user_link` under the local secret key |
| `passkey.ts` | Chromium's virtual authenticator over CDP (A-126's technique), with credential export and import |
| `principals.ts` | The principals, `e2e/.auth/` paths, and `signedInAs(...)` for specs |

## What the setup does

1. **Guard.** It reads the API URL and keys from `supabase status` only, never
   from an environment variable or a file. It refuses unless that URL is
   loopback and `PLAYWRIGHT_BASE_URL` is exactly `http://localhost:3000`, the
   WebAuthn origin. The config's web server uses the same predicate, and reads
   no key unless it passes. Every stack call takes the `GuardedStack` that only
   this predicate makes.
   Then a **probe**: a store sign-in with an address no Auth user holds. Its
   request shows which Supabase the server on :3000 calls. A reused server on
   another stack is refused here, before anything is touched.
2. **Plan.** It reads the seeded rows as `postgres`, in read-only transactions
   (`PGOPTIONS`), and compares them with
   `e2e/.auth/`. A principal with nothing on the stack and nothing saved is
   enrolled. A principal whose saved Auth user is the one the stack holds is
   signed in from what was saved. **Anything else is refused before anything is
   touched, with an instruction. The setup never resets the stack.** The
   refused states are:
   - enrolled on the stack, nothing saved;
   - saved, but the stack was reset since;
   - saved for a different Auth user;
   - not enrolled, and the seed's 24-hour window (A-131) has passed.
3. **Sign in.** For each principal:
   - **Store account** (A-170 (1)): an Auth user with a password generated for
     the run, linked as `store`, then signed in at `/sign-in`.
   - **Owner and Manager** (A-170 (2)): an invite from `generate_link`, linked
     as `user`. Its `token_hash` opens `/auth/confirm` in a context with a
     virtual authenticator. The person creates a passkey, the page's Server
     Action records it (`passkey_enrolled_at` is checked), and the passkey signs
     them in.
   - **System Administrator** (A-170 (3), A-171): the Auth user is created with
     the fabricated id, and an invite is generated for it. Then comes A-171's
     write: the window opens for one hour, immediately before the accept page.
     The passkey is enrolled the same way. There is no write-back (A-143), and
     the window is not cleared (A-170 consequence 6).

   Each session's claims are checked from the product's cookie. The cookie
   must bear the name Supabase gives the guarded stack's URL, and a personal
   session must carry `passkey` in `amr`. The setup project neither retries nor
   traces (sr-talbot, 2026-11-30): a trace would hold the store password and session cookies.
4. **Save.** Into the git-ignored `e2e/.auth/`:
   - `<principal>.state.json`: Playwright storage state;
   - `<principal>.json`: the passkey credential, or the store password, with
     the Auth user id.

   A re-run signs in with these and saves the passkey's new sign count.

## Using a principal in a spec

```ts
import { test } from "@playwright/test";
import { signedInAs } from "../fixtures/principals";

test.use(signedInAs("owner"));
```

Do not use shared state in a spec that ends or changes a session: a store
account reset, a deactivation or demotion, or a Store pick. Such a spec makes
its own principal through the product (A-170 consequence 4).

## Running it locally

```bash
supabase start                       # WITH the mail container: no -x mailpit
PLAYWRIGHT_BASE_URL=http://localhost:3000 pnpm e2e
```

Playwright's `webServer` runs `next dev` for `apps/web` on port 3000. It gives
the server the stack's URL and keys from `supabase status`, and writes them to
no file. A server already on port 3000 is reused.

The first run must fall inside the seed's 24-hour window. Only one e2e run may
use a stack at a time (A-170 consequence 2). After a run, the stack holds Auth
users, so `0060_seed.test.sql`'s *no row in `auth.users`* fails until a reset
(consequence 3).

To run against a copy of `supabase/` on other ports, set
`E2E_SUPABASE_WORKDIR` to that copy's directory. It chooses which local
project the CLI reads; the guard still applies.

The prototype has no sign-in, so this setup cannot target it. Drive the
prototype with `PLAYWRIGHT_BASE_URL=http://localhost:5273 npx playwright test --no-deps`.
With `--no-deps`, no principal is signed in.

In CI, job `7 e2e` in `.github/workflows/build-check.yml` starts a fresh stack
with the mail container. It builds and serves `apps/web` and runs the suite.
