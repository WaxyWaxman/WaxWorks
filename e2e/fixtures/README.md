# Fixtures

One helper per register **Needs** entry (A-85), seeding through the actor's
surface or `supabase/seed.sql` — never a direct table write (A-4).
The one exception is A-170's global setup: it does the seed's Auth half through
A-91's admin calls and `auth_user_link` on the local stack, and may read seeded
rows through the local CLI. Its one write is A-171's: the fabricated System
Administrator's `enrolment_open_until`, as `postgres`, on the local stack only.

## What is here

| File | What it does |
|---|---|
| `auth.setup.ts` | A-170's setup, run by the `setup` project that `chromium` depends on. Signs in the seeded principals through the product's own pages and saves each session: the store account, Owner, Manager and System Administrator, and (A-173 (3), M1-seed-3) Seed Records Annex's store account, Dev Owner Two, Dev Manager Two, and WaxWorks Other's store account, Owner and Manager. It also checks that `seededIds` finds every seeded Organization and Store |
| `stack.ts` | The guard, the reads as `postgres`, and A-171's one write (`openSysadminWindow`). `seededIds` reads the seeded Organizations' and Stores' ids by name (A-173 (3)), so no spec carries a literal id. The guard also holds the mail container's URL, from `supabase status`, to loopback |
| `auth-admin.ts` | The Auth half: Auth's admin create, `generate_link` (an invite, not mailed), and `app.auth_user_link` under the local secret key |
| `passkey.ts` | Chromium's virtual authenticator over CDP (A-126's technique), with credential export and import |
| `principals.ts` | The principals, each one's `KIND` (store, owner, manager, sysadmin), `e2e/.auth/` paths, and `signedInAs(...)` for specs. A seeded principal is only read: a spec that changes a principal or a Store makes its own in a worker-scoped Organization (A-173 (3)) |
| `mail.ts` | The local mail container, read with GET only (A-170): the message delivered to a run-tagged address, and an invite's one accept link, refused unless it is `/auth/confirm` on the WebAuthn origin. Nothing is deleted: the stack is shared |
| `invite.ts` | `acceptInvite`: an invite link opened in a fresh context with the virtual authenticator, a passkey created, the person signed in. `runTag` and `taggedEmail` for per-run names and addresses. The first pieces of A-173 (3)'s worker-scoped Organization |
| `organization.ts` | A-173 (3): `createOrganization` (the System Administrator onboards a tagged Organization, and its Owner accepts the emailed invite with a passkey) and `createStore` (the Owner creates a tagged Store and gets its store account; on a store session, `initials` answers whose act it is). `addOwner`: an Owner adds a second Owner at a Store with initials and a PIN, who accepts the invite. `storeSession`: a made Store's store account signed in. For a row whose subject is a Store-less Owner, or that needs more principals than the worker Organization holds |
| `worker-org.ts` | A-173 (3)'s worker-scoped Organization. `test` and `expect` for a spec that consumes state: `workerOrg` (one per worker, its Owner holding Store A) and `ownerPage` (the Owner's personal session, saved back after each test). The tests of one worker share it, so a test sets the pick or Store it needs and asserts only against what it made |
| `records.ts` | A-173 (1): `readAs` GETs a table from a fixed list (`RECORD_TABLES`) through PostgREST, with the acting principal's own session token (`sessionToken`, read after a page load) and the publishable key. It never writes. What RLS shows that principal is what a screen will show it |
| `till.ts` | The seeded Store's counter: naming a fresh browser's terminal (E-01 d2; pass the initials of someone assigned when the Store is not the seeded one), the PIN pad, and the seeded Manager's PIN. Type the correct PIN only — a wrong one counts toward the Store's throttle (E-01 d31) |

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

A spec that writes the seeded Organization (an Add, a terminal) carries a run
tag (`runTag()`) in every name and address it makes: the local stack is never
reset, so earlier runs' rows are still there.

## Reading mail

```ts
import { guard } from "../fixtures/stack";
import { inviteLink } from "../fixtures/mail";
import { acceptInvite } from "../fixtures/invite";

const link = await inviteLink(guard(), ownerEmail);   // the product's own send
const { context, page } = await acceptInvite(browser, link);
```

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
