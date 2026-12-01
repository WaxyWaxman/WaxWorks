-- Wax Works — the seed (architecture §7; A-101 as A-110, A-115, A-145, A-165 and A-170 amend it).
--
-- RULES (A-101, ratified 2026-09-20)
--
--   1. The seed exercises the write surface. Every row reaches the database
--      through a definer function (A-4) — never an `insert` where a function
--      exists — so this file is the first integration test of every function
--      it touches. A function that cannot seed its own artifact has a gap, and
--      a definer function that refuses a seeded value fails `db reset` for every
--      developer at once — intended (A-101).
--
--   2. The exceptions, each marked in place with a comment naming its decision:
--        - BOOTSTRAP rows that exist before any actor does: the fabricated
--          System Administrator (A-110) the seed's organization_create runs as,
--          and the fabricated PIN pepper (A-115). Since A-145 the first
--          Organization and its first Owner are NOT bootstrap rows: the seed
--          calls organization_create (S) under the fabricated row's sysadmin
--          claims, as production's System Administrator does.
--        - The AUTH HALF of anything A-91 covers — the store account, an invite,
--          a reset — is an admin API call the seed cannot make. A seeded store
--          account and a seeded invited Owner have `auth_user_id` null, and
--          auth_user_link is not called.
--
--   3. Claims per block. Before each block the seed sets `request.jwt.claims`
--      to the shape A-87's access-token hook issues for that principal — the
--      claims authz.org_id(), authz.store_id(), authz.user_id() and
--      authz.principal() read (A-124) — so it runs as a session the functions
--      accept. This is the one place the claim shape is exercised without
--      Supabase Auth; a change to A-87's hook breaks the seed first. The claims
--      are cleared at the end of the file.
--
--   4. Refusal (A-165, amending A-101's refusal clause). Before writing
--      anything, the seed refuses a database in which any Organization, any
--      system_administrators row or a pin_pepper Vault secret already exists,
--      and then creates its fabricated pepper unconditionally.
--      Production holds a pepper and its System Administrators before its first
--      Organization (runbook), so reading Organizations alone would let a
--      mistaken `db push --include-seed` or `db reset --linked` install this
--      file's public pepper and an active fabricated System Administrator there.
--      It never runs against production: a seeded PIN is a known credential
--      (A-100, A-101, A-109).
--
-- The seeded values (one Organization, its Owner, one Store, one Manager, one
-- Employee) were approved 2026-11-28 by sr-talbot with docs/build/orders/M1-seed.md.
-- A-173 (3) adds the shapes end-to-end specs only read — a second Owner who creates
-- a second Store in that Organization and adds its Manager, and a second
-- Organization with its own Owner, Store and Manager — approved 2026-12-01 by
-- sr-talbot with docs/build/orders/M1-seed-3.md (blocks 4 to 8).
-- Every address is under `.test`, a reserved top-level domain, so none can
-- receive mail. §7's taxonomy, tax types, cells, Sections, genres and gift-card
-- entry are M2's (A-53, A-112) and are not seeded here.

-- The whole seed is one statement, so it writes everything or nothing, and a
-- refusal stops it whatever client runs the file — `db reset` stops at the first
-- error, but psql without ON_ERROR_STOP would run on past a refusal raised as a
-- separate statement.
do $$
declare
  -- A-110 (M1-seed-2, approved 2026-11-30 by sr-talbot): RFC 9562 version-4 form —
  -- version nibble 4, variant nibble 8 — so the id passes the strictest uuid check
  -- a caller may apply, Zod 4's z.string().uuid() among them, as well as Postgres's
  -- uuid type. The previous value (version 0, variant 5) was refused by that Zod
  -- check before an S call reached the database; what the contracts check is
  -- M1-contracts-4's to set, and this value passes either way. `5eed` keeps it
  -- findable. A hand-picked replacement must keep that shape (0060_seed.test.sql).
  c_sysadmin constant uuid := '00000000-0000-4000-8000-5eed00000001';
  v_out      jsonb;
  v_org_id   uuid;
  v_owner_id uuid;
  v_store_id uuid;
  v_manager  uuid;
  -- A-173 (3), M1-seed-3: the second Store's Owner and Store, and the second Organization's.
  v_owner2_id        uuid;
  v_annex_id         uuid;
  v_other_org_id     uuid;
  v_other_owner_id   uuid;
  v_other_store_id   uuid;
begin
  -- A-165, A-101: the refusal, first — before the pepper, the fabricated row or any
  -- call. Any one of the three means this is not a freshly reset database.
  if exists (select 1 from public.organizations)
     or exists (select 1 from public.system_administrators)
     or exists (select 1 from vault.secrets where name = 'pin_pepper') then
    raise exception 'seed_refused: the database already holds an Organization, a System Administrator or a pin_pepper secret; the seed runs only against an empty database and never against production (A-101, A-165)';
  end if;

  -- BOOTSTRAP (A-115, A-101 as amended): the PIN pepper. Production's is created
  -- by hand, generated in the database and seen by nobody (runbook). This one is
  -- FIXED AND FABRICATED — public by construction, harmless wherever the seed runs,
  -- since no real PIN exists here, and production is never seeded. Before any PIN
  -- is set below. Unconditional (A-165): the refusal above has already stopped a
  -- database holding a pepper.
  perform vault.create_secret('waxworks-local-pin-pepper-fabricated-not-a-secret', 'pin_pepper');

  -- BOOTSTRAP (A-110, as A-145 amends it): one fabricated System Administrator, the
  -- actor the seed's organization_create runs as. Stands in for the row a project
  -- owner writes by hand in production (runbook); production never holds this one.
  -- Its auth_user_id is a fixed uuid the seed creates no Auth user for (A-101's
  -- Auth half); A-170's end-to-end setup may later create one with this id on the
  -- local stack. A-171: the seed writes no enrolment window — enrolment_open_until
  -- stays null on every database the seed reaches, and A-170's setup opens the
  -- window itself, on the local stack only.
  insert into public.system_administrators (auth_user_id, name, active)
  values (c_sysadmin, 'Seed System Administrator', true);

  -- ── Block 1 — A-145, S-01 d5: the Organization and its first Owner ────────
  -- The sysadmin principal as A-87's hook issues it (A-110): role and principal
  -- sysadmin, the Auth user as `sub`, no org_id, store_id or user_id.
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'sysadmin', 'sub', c_sysadmin, 'principal', 'sysadmin')::text, false);
  v_out := app.organization_create(
    p_actor_user_id => c_sysadmin,
    p_request_id    => gen_random_uuid(),
    p_name          => 'WaxWorks Dev',
    p_owner_name    => 'Dev Owner',
    p_owner_email   => 'owner@seed.waxworks.test');
  v_org_id := (v_out ->> 'org_id')::uuid;
  v_owner_id := (v_out ->> 'owner_user_id')::uuid;

  -- ── Block 2 — A-112, O-01 d2, E-01 d36: the Store, on the Owner's personal session ──
  -- The personal-session shape A-87's hook issues for an Owner with no Store
  -- picked: principal person, org_id, user_id, no store_id. No `sub`, by design:
  -- the seeded Owner has no Auth user (A-101's Auth half), so there is none to
  -- name, and the header reads user_id, not sub.
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', v_org_id, 'user_id', v_owner_id)::text, false);
  -- O-01 d2: a trading name and a store account email; store_create writes the
  -- settings, tenders, currencies, tax group and settings_log rows (A-112), and
  -- on a personal session moves the Owner's pick to the new Store (E-01 d36, d43).
  -- The store account itself is the Auth half: no Auth user is created here.
  v_out := app.store_create(
    p_actor_user_id       => v_owner_id,
    p_actor_initials      => null,
    p_request_id          => gen_random_uuid(),
    p_trading_name        => 'Seed Records',
    p_store_account_email => 'store@seed.waxworks.test');
  if v_out ? 'code' then
    raise exception 'seed: store_create refused: %', v_out;
  end if;
  v_store_id := (v_out ->> 'store_id')::uuid;

  -- ── Block 3 — §7, M-04 d27, d28, d34: Users, assignments and the Manager's PIN ──
  -- The same Owner's personal session, now with the Store store_create picked
  -- (E-01 d36, d43): the hook issues the pick as store_id. Still no `sub`, by
  -- design: the seeded Owner has no Auth user (A-101's Auth half), and a person's
  -- functions read user_id — only the sysadmin header reads `sub` (block 1).
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', v_org_id, 'user_id', v_owner_id,
                       'store_id', v_store_id)::text, false);
  -- M-04 d27, d34, d35: a Manager is assigned with initials, and one holding a
  -- Store is added with a PIN — user_add requires it (pin_required otherwise).
  -- Invited (M-04 d29); the invite's Auth half is not sent here (A-101).
  v_out := app.user_add(
    p_actor_user_id  => v_owner_id,
    p_actor_initials => null,
    p_request_id     => gen_random_uuid(),
    p_display_name   => 'Dev Manager',
    p_initials       => 'DM',
    p_role           => 'manager',
    p_email          => 'manager@seed.waxworks.test',
    p_store_ids      => array[v_store_id],
    p_pin            => '1234');
  if v_out ? 'code' then
    raise exception 'seed: user_add (Dev Manager) refused: %', v_out;
  end if;
  v_manager := (v_out ->> 'user_id')::uuid;
  -- M-04 d28: an Employee has no PIN and, here, no email (M-04 d36).
  v_out := app.user_add(
    p_actor_user_id  => v_owner_id,
    p_actor_initials => null,
    p_request_id     => gen_random_uuid(),
    p_display_name   => 'Dev Employee',
    p_initials       => 'DE',
    p_role           => 'employee',
    p_store_ids      => array[v_store_id]);
  if v_out ? 'code' then
    raise exception 'seed: user_add (Dev Employee) refused: %', v_out;
  end if;
  -- M-04 d28, as d50 and d51 amend it: the Manager's PIN set by an Owner, on a
  -- personal session. The same digits user_add wrote, so this exercises
  -- user_set_pin without changing the credential; a returned refusal (A-119's
  -- pin_clash) fails the seed rather than passing silently.
  v_out := app.user_set_pin(
    p_actor_user_id  => v_owner_id,
    p_actor_initials => null,
    p_request_id     => gen_random_uuid(),
    p_user_id        => v_manager,
    p_pin            => '1234');
  if v_out ? 'code' then
    raise exception 'seed: user_set_pin (Dev Manager) refused: %', v_out;
  end if;

  -- ══ A-173 (3): the read-only multi-Store and multi-Organization shapes ══════
  -- Approved 2026-12-01 by sr-talbot with docs/build/orders/M1-seed-3.md: a second
  -- Store in WaxWorks Dev, created by a second Owner, and a second Organization with
  -- its own Owner, Manager and Store. Each new Owner holds no Store, initials or PIN,
  -- as the first does (M-04 d34); each new Manager holds one Store, initials and a
  -- PIN distinct from every other seeded PIN (M-04 d35, A-119). A spec that consumes
  -- a principal or moves a pick makes its own Organization through the product instead.

  -- Still block 3's claims — Dev Owner on a personal session, Seed Records picked.
  -- M-04 d30, d34: the second Owner, added by an Owner, holding no Store, so no
  -- initials and no PIN. Invited (M-04 d29); the invite's Auth half is not sent (A-101).
  v_out := app.user_add(
    p_actor_user_id  => v_owner_id,
    p_actor_initials => null,
    p_request_id     => gen_random_uuid(),
    p_display_name   => 'Dev Owner Two',
    p_role           => 'owner',
    p_email          => 'owner2@seed.waxworks.test');
  if v_out ? 'code' then
    raise exception 'seed: user_add (Dev Owner Two) refused: %', v_out;
  end if;
  v_owner2_id := (v_out ->> 'user_id')::uuid;

  -- ── Block 4 — O-01 d2, E-01 d36, d43: the second Store, on the second Owner's personal session ──
  -- The personal-session shape with no Store picked, for Dev Owner Two. No `sub`, by
  -- design: the seeded Owner has no Auth user (A-101's Auth half). Created on their
  -- own session, so the pick store_create moves is theirs: Dev Owner's stays Seed
  -- Records, because A-170's setup signs Dev Owner in as a shared principal.
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', v_org_id, 'user_id', v_owner2_id)::text, false);
  v_out := app.store_create(
    p_actor_user_id       => v_owner2_id,
    p_actor_initials      => null,
    p_request_id          => gen_random_uuid(),
    p_trading_name        => 'Seed Records Annex',
    p_store_account_email => 'store2@seed.waxworks.test');
  if v_out ? 'code' then
    raise exception 'seed: store_create (Seed Records Annex) refused: %', v_out;
  end if;
  v_annex_id := (v_out ->> 'store_id')::uuid;

  -- ── Block 5 — M-04 d27, d34, d35: the second Manager, at the second Store only ──
  -- Dev Owner Two's personal session with the Store they just created picked (E-01
  -- d43). Still no `sub`, by design: the seeded Owner has no Auth user (A-101).
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', v_org_id, 'user_id', v_owner2_id,
                       'store_id', v_annex_id)::text, false);
  v_out := app.user_add(
    p_actor_user_id  => v_owner2_id,
    p_actor_initials => null,
    p_request_id     => gen_random_uuid(),
    p_display_name   => 'Dev Manager Two',
    p_initials       => 'DT',
    p_role           => 'manager',
    p_email          => 'manager2@seed.waxworks.test',
    p_store_ids      => array[v_annex_id],
    p_pin            => '2345');
  if v_out ? 'code' then
    raise exception 'seed: user_add (Dev Manager Two) refused: %', v_out;
  end if;

  -- ── Block 6 — A-145, S-01 d5: the second Organization and its Owner ───────
  -- Block 1's sysadmin claims again, for the same fabricated System Administrator.
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'sysadmin', 'sub', c_sysadmin, 'principal', 'sysadmin')::text, false);
  v_out := app.organization_create(
    p_actor_user_id => c_sysadmin,
    p_request_id    => gen_random_uuid(),
    p_name          => 'WaxWorks Other',
    p_owner_name    => 'Other Owner',
    p_owner_email   => 'owner@other.waxworks.test');
  v_other_org_id := (v_out ->> 'org_id')::uuid;
  v_other_owner_id := (v_out ->> 'owner_user_id')::uuid;

  -- ── Block 7 — O-01 d2, E-01 d36: its Store, on its Owner's personal session ──
  -- The personal-session shape with no Store picked, for Other Owner. No `sub`, by
  -- design: the seeded Owner has no Auth user (A-101's Auth half).
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', v_other_org_id, 'user_id', v_other_owner_id)::text, false);
  v_out := app.store_create(
    p_actor_user_id       => v_other_owner_id,
    p_actor_initials      => null,
    p_request_id          => gen_random_uuid(),
    p_trading_name        => 'Other Records',
    p_store_account_email => 'store@other.waxworks.test');
  if v_out ? 'code' then
    raise exception 'seed: store_create (Other Records) refused: %', v_out;
  end if;
  v_other_store_id := (v_out ->> 'store_id')::uuid;

  -- ── Block 8 — M-04 d27, d34, d35: its Manager ──────────────────────────────
  -- Other Owner's personal session with Other Records picked (E-01 d43). Still no
  -- `sub`, by design: the seeded Owner has no Auth user (A-101).
  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', v_other_org_id, 'user_id', v_other_owner_id,
                       'store_id', v_other_store_id)::text, false);
  v_out := app.user_add(
    p_actor_user_id  => v_other_owner_id,
    p_actor_initials => null,
    p_request_id     => gen_random_uuid(),
    p_display_name   => 'Other Manager',
    p_initials       => 'OM',
    p_role           => 'manager',
    p_email          => 'manager@other.waxworks.test',
    p_store_ids      => array[v_other_store_id],
    p_pin            => '3456');
  if v_out ? 'code' then
    raise exception 'seed: user_add (Other Manager) refused: %', v_out;
  end if;
end
$$;

-- A-101 rule 3: the claims are cleared at the end of the file.
select set_config('request.jwt.claims', '', false);
