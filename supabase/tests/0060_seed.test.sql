-- M1 seed (D) — what `supabase db reset` leaves behind (docs/build/orders/M1-seed.md).
-- Rows 2, 3, 4, 6, 7, 8, 9, 10, 16, 17 and 19 of the order, and rows 1, 3–9 of
-- docs/build/orders/M1-seed-3.md (A-173's second Organization and second Store, at
-- the end). Reads the seeded state; writes nothing that survives (the terminals and
-- the hook's links below are fixtures, rolled back).
--
-- Row 19: every count reads the seed's own rows — the Organization whose creation
-- entry names the fabricated System Administrator, the system_administrators row
-- with the fixed uuid — so a committed row another suite left behind fails nothing
-- here it does not concern. Whether the database held anything before the seed is
-- A-165's refusal's question, not this file's.
--
--   A-145         - the Organization and first Owner through organization_create,
--                   under the fabricated System Administrator's sysadmin claims.
--   A-110         - one fabricated system_administrators row, the actor on that log.
--   A-115         - the fabricated PIN pepper, present before any PIN is set.
--   A-112, O-01 d2, A-142 - the Store through store_create, with its settings.
--   A-101         - the Auth half: nothing seeded has an auth_user_id.
--   E-01 d36      - the Store the Owner creates becomes their pick.
--   O-01 d18      - every seeded address distinct, trimmed and case-folded.
--   M-04 d27, d28, d34 - Users by user_add, assigned; a Manager's PIN by user_set_pin.
--   M-04 d28, d35, d50, d51 - user_set_pin ran: a second pin_set, after invite_sent.
--   A-101, A-87   - block 1's sysadmin claims are what the access-token hook issues.
--
-- The seeded values are the order's, approved 2026-11-28 by sr-talbot under its
-- Needs a human. The fabricated System Administrator's id is M1-seed-2's
-- (docs/build/orders/M1-seed-2.md), approved 2026-11-30 by sr-talbot.
begin;
select no_plan();

-- M1-seed-2 rows 1, 5: an RFC 9562 version-4-form constant, the shape Zod 4's
-- z.string().uuid() accepts, so it passes whichever uuid check a contract applies.
create function pg_temp.sysadmin() returns uuid language sql immutable as $$
  select '00000000-0000-4000-8000-5eed00000001'::uuid
$$;
-- Row 19: a seeded Organization is one whose creation entry says the fabricated
-- System Administrator created it. M1-seed-3: the seed creates two (A-173), so each
-- is found by that entry and by its name.
create function pg_temp.seeded_org(p_name text) returns uuid language sql stable as $$
  select o.id from public.organizations o
   where o.log -> 0 ->> 'action' = 'organization_created'
     and (o.log -> 0 ->> 'actor_user_id')::uuid = pg_temp.sysadmin()
     and o.name = p_name
$$;
create function pg_temp.org() returns uuid language sql stable as $$
  select pg_temp.seeded_org('WaxWorks Dev')
$$;
create function pg_temp.store() returns uuid language sql stable as $$
  select s.id from public.stores s where s.org_id = pg_temp.org() and s.trading_name = 'Seed Records'
$$;
create function pg_temp.person(p_email text) returns uuid language sql stable as $$
  select u.id from public.users u where u.org_id = pg_temp.org() and u.email = p_email
$$;
create function pg_temp.employee() returns uuid language sql stable as $$
  select u.id from public.users u where u.org_id = pg_temp.org() and u.display_name = 'Dev Employee'
$$;

-- ── Row 3: A-110 — one fabricated System Administrator ─────────────────────
select is((select count(*)::int from public.system_administrators a where a.auth_user_id = pg_temp.sysadmin()), 1,
  'A-110 - the seed writes its one system_administrators row, the fixed uuid');
select is((select row(a.auth_user_id, a.name, a.active)::text from public.system_administrators a
            where a.auth_user_id = pg_temp.sysadmin()),
  row(pg_temp.sysadmin(), 'Seed System Administrator', true)::text,
  'A-110 - the fabricated row: a fixed auth_user_id, named Seed System Administrator, active');

-- ── M1-seed-2 row 1: A-110 — the S functions are exercisable through the contracts ──
-- The shape Zod 4's z.string().uuid() accepts: version nibble 1-8, variant nibble 8-b,
-- the strictest uuid check a caller may apply. The seeded row is found by its name,
-- not by pg_temp.sysadmin(), so this fails whatever constant seed.sql holds outside
-- that shape — the guard against a hand-picked memorable id returning, whatever the
-- contracts check today. ok(coalesce(…, false)): no row fails.
select ok(coalesce((select count(*) = 1 and bool_and(a.auth_user_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
                      from public.system_administrators a where a.name = 'Seed System Administrator'), false),
  'A-110 - the seeded System Administrator''s auth_user_id is RFC 9562-shaped (version 1-8, variant 8-b), the shape Zod 4''s z.string().uuid() accepts');
select ok(coalesce((select a.auth_user_id = '00000000-0000-4000-8000-5eed00000001'::uuid and a.active
                      from public.system_administrators a where a.name = 'Seed System Administrator'), false),
  'A-110 - the seeded System Administrator row is active and holds 00000000-0000-4000-8000-5eed00000001, the value approved with M1-seed-2');

-- ── M1-e2e-sign-in row 7: A-171 — the seed writes no enrolment window ──────
-- The fabricated row stays as A-110 and A-145 made it. A-170's setup opens the
-- window itself, on the local stack only. Neither assertion compares with the
-- clock: a stack reset days ago reads the same as one reset a second ago.
-- ok(coalesce(…, false)): a missing row fails rather than passing.
select ok(coalesce((select a.enrolment_open_until is null from public.system_administrators a
                     where a.auth_user_id = pg_temp.sysadmin()), false),
  'A-171 - the fabricated System Administrator row carries no enrolment window: enrolment_open_until is null');
-- What a null window means (A-131; hook :44-53): fed the fabricated row's event with
-- no passkey in amr, the hook refuses it outright, so no enrolment session is issued.
select is(authz.access_token_hook(jsonb_build_object(
            'user_id', pg_temp.sysadmin(),
            'claims', jsonb_build_object('sub', pg_temp.sysadmin(), 'role', 'authenticated',
                                         'amr', jsonb_build_array(jsonb_build_object('method', 'otp'))))),
  jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'no_principal')),
  'A-171, A-131 - with no window, the hook issues the fabricated System Administrator no enrolment session: no_principal');

-- ── Row 2: A-145 — the Organization and its first Owner, by organization_create ──
-- M1-seed-3 row 1: two since A-173, each by name; was exactly one (M1-seed row 2).
select is((select array_agg(o.name order by o.name) from public.organizations o
            where o.log -> 0 ->> 'action' = 'organization_created'
              and (o.log -> 0 ->> 'actor_user_id')::uuid = pg_temp.sysadmin()),
          array['WaxWorks Dev', 'WaxWorks Other'],
  'A-145, A-173 - exactly two Organizations are seeded, WaxWorks Dev and WaxWorks Other: their creation entries, and only theirs, name the fabricated System Administrator');
select is((select row(o.name, o.active)::text from public.organizations o where o.id = pg_temp.org()), row('WaxWorks Dev', true)::text,
  'A-145 - the seeded Organization is WaxWorks Dev, active');
select is((select o.log -> 0 ->> 'action' from public.organizations o where o.id = pg_temp.org()), 'organization_created',
  'A-145 - its organizations.log opens with organization_created, written by the function');
select is((select (o.log -> 0 ->> 'actor_user_id')::uuid from public.organizations o where o.id = pg_temp.org()), pg_temp.sysadmin(),
  'A-145, A-110 - the creation entry names the fabricated System Administrator as actor');
select is((select o.log -> 0 ->> 'principal' from public.organizations o where o.id = pg_temp.org()), 'sysadmin',
  'A-145 - the creation entry''s principal is sysadmin');
-- ok(coalesce(a = b, false)) rather than is(a, b): is() passes null = null, which an
-- empty database gives (the red run, before the seed was written).
select ok(coalesce((select (o.log -> 0 ->> 'actor_user_id')::uuid from public.organizations o where o.id = pg_temp.org())
          = (select a.auth_user_id from public.system_administrators a where a.auth_user_id = pg_temp.sysadmin() and a.active), false),
  'A-110 - the active system_administrators row is the actor on the creation entry');
-- M1-seed-3 row 1: WaxWorks Dev holds two Owners since A-173, each by name; was one.
select is((select array_agg(u.display_name order by u.display_name) from public.users u
            where u.org_id = pg_temp.org() and u.role = 'owner'),
          array['Dev Owner', 'Dev Owner Two'],
  'A-145, A-173 - WaxWorks Dev''s Owners are exactly Dev Owner and Dev Owner Two');
select is((select row(u.display_name, u.email, u.active, u.initials, u.auth_user_id)::text
             from public.users u where u.org_id = pg_temp.org() and u.role = 'owner' and u.display_name = 'Dev Owner'),
          row('Dev Owner', 'owner@seed.waxworks.test', true, null::text, null::uuid)::text,
  'A-145, S-01 d5 - the Owner: Dev Owner, owner@seed.waxworks.test, active, no initials, auth_user_id null');
select ok(coalesce((select (o.log -> 0 -> 'after' ->> 'owner_user_id')::uuid from public.organizations o where o.id = pg_temp.org())
          = pg_temp.person('owner@seed.waxworks.test'), false),
  'A-145 - the creation entry names the seeded Owner, so organization_create wrote both');
select is((select count(*)::int from public.store_assignments a where a.user_id = pg_temp.person('owner@seed.waxworks.test')), 0,
  'S-01 d5, M-04 d34 - the Owner is unassigned (no initials), as approved under Needs a human');
select is((select count(*)::int from public.user_pins p where p.user_id = pg_temp.person('owner@seed.waxworks.test')), 0,
  'S-01 d5 - the Owner holds no PIN, as approved under Needs a human');

-- ── Row 4: A-115 — the pepper ──────────────────────────────────────────────
select lives_ok($$ select authz.pin_pepper() $$, 'A-115 - authz.pin_pepper() returns without raising on the seeded database');

-- ── Row 6: A-112, O-01 d2, A-142 — the Store, by store_create ──────────────
-- M1-seed-3 row 1: WaxWorks Dev holds two Stores since A-173, each by name; was one.
select is((select array_agg(s.trading_name order by s.trading_name) from public.stores s where s.org_id = pg_temp.org()),
          array['Seed Records', 'Seed Records Annex'],
  'A-112, A-173 - WaxWorks Dev''s Stores are exactly Seed Records and Seed Records Annex');
select is((select row(s.store_number, s.position, s.trading_name, s.store_account_email, s.auth_user_id)::text
             from public.stores s where s.id = pg_temp.store()),
          row(1000001, 1, 'Seed Records', 'store@seed.waxworks.test', null::uuid)::text,
  'A-142, O-01 d2 - the Store: Store ID 1000001, position 1, Seed Records, store@seed.waxworks.test, auth_user_id null');
select is((select count(*)::int from public.store_settings ss where ss.store_id = pg_temp.store()), 1,
  'A-112, O-01 d2 - store_create wrote the Store''s store_settings row');
select is((select count(*)::int from public.tender_types t where t.store_id = pg_temp.store()), 12,
  'A-112, O-01 d2 - store_create wrote twelve tender_types');
select is((select count(*)::int from public.currencies c where c.store_id = pg_temp.store()), 2,
  'A-112, O-01 d2 - store_create wrote two currencies');
select is((select count(*)::int from public.tax_groups g where g.store_id = pg_temp.store()), 1,
  'A-112, O-01 d2 - store_create wrote one tax_groups row');
select ok((select count(*) from public.settings_log l where l.store_id = pg_temp.store()) > 0,
  'A-112 - store_create wrote settings_log rows for the Store');
select is((select count(*)::int from public.settings_log l
            where l.store_id = pg_temp.store() and l.actor_user_id is distinct from pg_temp.person('owner@seed.waxworks.test')), 0,
  'A-112 - every settings_log row names the seeded Owner as actor');
select is((select s.log -> 0 ->> 'principal' from public.stores s where s.id = pg_temp.store()), 'person',
  'A-101 - store_create ran on the Owner''s personal session');

-- ── Row 7: A-101 — the Auth half ───────────────────────────────────────────
select is((select count(*)::int from public.stores s where s.org_id = pg_temp.org() and s.auth_user_id is not null), 0,
  'A-101 - no seeded Store has an auth_user_id (the Auth half)');
select is((select count(*)::int from public.users u where u.org_id = pg_temp.org() and u.auth_user_id is not null), 0,
  'A-101 - no seeded User has an auth_user_id (the Auth half)');
select is((select count(*)::int from auth.users), 0, 'A-101 - the seed creates no Auth user');

-- ── Row 8: E-01 d36 — the Owner's pick ─────────────────────────────────────
select ok(coalesce((select u.selected_store_id from public.users u where u.id = pg_temp.person('owner@seed.waxworks.test')) = pg_temp.store(), false),
  'E-01 d36, d43 - the Store the Owner created is their pick');

-- ── Row 9: O-01 d18 — distinct addresses ───────────────────────────────────
select is((select count(*)::int from (
             select pg_catalog.lower(pg_catalog.btrim(e, E' \t\n\r')) k from (
               select u.email e from public.users u where u.org_id = pg_temp.org() and u.email is not null
               union all
               select s.store_account_email from public.stores s where s.org_id = pg_temp.org() and s.store_account_email is not null) x
             group by 1 having count(*) > 1) d), 0,
  'O-01 d18 - no two of the seeded Organization''s addresses are equal ignoring case');

-- ── Row 10: §7, M-04 d27, d28, d34 — the Users ─────────────────────────────
-- M1-seed-3 row 1: five since A-173, each by name; was three.
select is((select array_agg(row(u.display_name, u.role)::text order by u.display_name) from public.users u where u.org_id = pg_temp.org()),
          array[row('Dev Employee', 'employee')::text, row('Dev Manager', 'manager')::text, row('Dev Manager Two', 'manager')::text,
                row('Dev Owner', 'owner')::text, row('Dev Owner Two', 'owner')::text],
  'M-04 d27, A-173 - WaxWorks Dev''s Users are exactly Dev Employee, Dev Manager, Dev Manager Two, Dev Owner and Dev Owner Two, in those roles');
select is((select row(u.role, u.initials, u.display_name, u.active)::text from public.users u
            where u.id = pg_temp.person('manager@seed.waxworks.test')),
          row('manager', 'DM', 'Dev Manager', true)::text,
  'M-04 d27, d34 - the Manager: Dev Manager, initials DM, active');
select is((select row(u.role, u.initials, u.active)::text from public.users u where u.id = pg_temp.employee()),
          row('employee', 'DE', true)::text,
  'M-04 d27, d34 - the Employee: Dev Employee, initials DE, active');
select is((select array_agg(a.store_id) from public.store_assignments a where a.user_id = pg_temp.person('manager@seed.waxworks.test')),
          array[pg_temp.store()], 'M-04 d27 - the Manager is assigned to the seeded Store');
select is((select array_agg(a.store_id) from public.store_assignments a where a.user_id = pg_temp.employee()),
          array[pg_temp.store()], 'M-04 d27 - the Employee is assigned to the seeded Store');
-- M1-seed-3 row 8: two Managers since A-173, each by name; was a count of one.
select is((select array_agg(u.display_name order by u.display_name) from public.user_pins p
             join public.users u on u.id = p.user_id
            where u.org_id = pg_temp.org() and u.role = 'manager'),
          array['Dev Manager', 'Dev Manager Two'],
  'M-04 d28 - each seeded Manager has a user_pins row: Dev Manager and Dev Manager Two');
select is((select count(*)::int from public.user_pins p
             join public.users u on u.id = p.user_id
            where u.org_id = pg_temp.org() and u.role = 'employee'), 0,
  'M-04 d28 - no seeded Employee has a user_pins row');
select ok((select u.log @> '[{"action": "pin_set"}]'::jsonb from public.users u where u.id = pg_temp.person('manager@seed.waxworks.test')),
  'M-04 d28 - the Manager''s PIN was set through the write surface (pin_set logged)');

-- ── Row 16: M-04 d28 as d50, d51 amend it, with d35 — user_set_pin ran ─────
-- user_add writes a store-holding Manager's PIN (d35) and logs pin_set before
-- invite_sent; the seed's user_set_pin re-sets it and logs a second pin_set after.
-- Without the user_set_pin call the log holds one, and these fail.
create function pg_temp.mlog() returns table (action text, n bigint) language sql stable as $$
  select e ->> 'action', x.n
    from public.users u, jsonb_array_elements(u.log) with ordinality x(e, n)
   where u.id = pg_temp.person('manager@seed.waxworks.test')
$$;
select is((select count(*)::int from pg_temp.mlog() where action = 'pin_set'), 2,
  'M-04 d28, d35 - the seeded Manager''s log holds exactly two pin_set entries: user_add''s and user_set_pin''s');
-- Finding 17: the whole order, not only the last pin_set — user_add's before
-- invite_sent, user_set_pin's after it.
select is((select array_agg(action order by n) from pg_temp.mlog() where action in ('pin_set', 'invite_sent')),
          array['pin_set', 'invite_sent', 'pin_set'],
  'M-04 d28, d35, d50, d51 - pin_set, invite_sent, pin_set in that order: user_add''s PIN before the invite, user_set_pin''s after it');
select is((select p.set_by from public.user_pins p where p.user_id = pg_temp.person('manager@seed.waxworks.test')), 'owner',
  'M-04 d50, d51 - the held PIN was set by an Owner (user_pins.set_by = owner)');

-- ── Row 17: A-101, A-87 — block 1's claims are the hook's ──────────────────
-- seed.sql block 1's claims, copied as a literal; tests/seed.test.ts holds this
-- literal equal to the file's, key for key, so the chain is hook = literal = seed.
create function pg_temp.seed_block1_claims() returns jsonb language sql immutable as $$
  select jsonb_build_object('role', 'sysadmin', 'sub', pg_temp.sysadmin(), 'principal', 'sysadmin')
$$;
-- Finding 25: role too — block 1 and the hook both set it.
create function pg_temp.principal_shape(c jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('role', c -> 'role', 'principal', c -> 'principal', 'org_id', c -> 'org_id',
                            'store_id', c -> 'store_id', 'user_id', c -> 'user_id')
$$;
-- The event Supabase Auth sends for the fabricated row signing in by passkey.
select is(pg_temp.principal_shape(authz.access_token_hook(jsonb_build_object(
            'user_id', pg_temp.sysadmin(),
            'claims', jsonb_build_object('sub', pg_temp.sysadmin(), 'role', 'authenticated',
                                         'amr', jsonb_build_array(jsonb_build_object('method', 'passkey'))))) -> 'claims'),
          pg_temp.principal_shape(pg_temp.seed_block1_claims()),
  'A-101, A-87 - the access-token hook, fed the fabricated System Administrator''s event, issues the role, principal, org_id, store_id and user_id seed.sql block 1 sets');

-- Integration: the seeded PIN resolves to the seeded Manager at the seeded Store.
-- The terminal is a fixture of this test only, rolled back.
insert into public.terminals (id, org_id, store_id, name)
values ('00000000-0000-0000-5eed-0000000000a1', pg_temp.org(), pg_temp.store(), 'Seed test till');
select set_config('request.jwt.claims',
  jsonb_build_object('role', 'authenticated', 'principal', 'store', 'org_id', pg_temp.org(), 'store_id', pg_temp.store())::text, true);
select is((app.manager_authorize_pin(p_pin => '1234', p_terminal_id => '00000000-0000-0000-5eed-0000000000a1',
                                     p_request_id => gen_random_uuid()) ->> 'user_id')::uuid,
          pg_temp.person('manager@seed.waxworks.test'),
  'M-04 d28 - manager_authorize_pin on a store session of the seeded Store resolves the seeded Manager''s PIN to that Manager');
select set_config('request.jwt.claims', '', true);

-- ══ M1-seed-3: A-173 (3) — a second Organization and a second Store ═══════════
-- docs/build/orders/M1-seed-3.md, the values approved 2026-12-01 by sr-talbot under
-- its Needs a human. Every shape is found by name — Organization, Store trading name,
-- User display name — never by a count alone.
create function pg_temp.other_org() returns uuid language sql stable as $$
  select pg_temp.seeded_org('WaxWorks Other')
$$;
create function pg_temp.user_named(p_org uuid, p_name text) returns uuid language sql stable as $$
  select u.id from public.users u where u.org_id = p_org and u.display_name = p_name
$$;
create function pg_temp.store_named(p_org uuid, p_name text) returns uuid language sql stable as $$
  select s.id from public.stores s where s.org_id = p_org and s.trading_name = p_name
$$;
create function pg_temp.annex() returns uuid language sql stable as $$
  select pg_temp.store_named(pg_temp.org(), 'Seed Records Annex')
$$;
create function pg_temp.other_store() returns uuid language sql stable as $$
  select pg_temp.store_named(pg_temp.other_org(), 'Other Records')
$$;

-- ── Row 1: A-173 — the shapes, by name ─────────────────────────────────────
select is((select row(o.name, o.active)::text from public.organizations o where o.id = pg_temp.other_org()),
          row('WaxWorks Other', true)::text,
  'A-173 - the second Organization is WaxWorks Other, active');
select is((select array_agg(s.trading_name order by s.trading_name) from public.stores s where s.org_id = pg_temp.other_org()),
          array['Other Records'],
  'A-173 - WaxWorks Other''s Stores are exactly Other Records');
select is((select array_agg(row(u.display_name, u.role)::text order by u.display_name) from public.users u where u.org_id = pg_temp.other_org()),
          array[row('Other Manager', 'manager')::text, row('Other Owner', 'owner')::text],
  'A-173 - WaxWorks Other''s Users are exactly Other Manager and Other Owner, in those roles: no Employee');
select is((select row(u.role, u.initials, u.display_name, u.active)::text from public.users u
            where u.id = pg_temp.employee()),
          row('employee', 'DE', 'Dev Employee', true)::text,
  'A-173 - the seeded Employee is unchanged: Dev Employee, initials DE, active');
select is((select array_agg(a.store_id) from public.store_assignments a where a.user_id = pg_temp.employee()),
          array[pg_temp.store()], 'A-173 - the seeded Employee still holds Seed Records only');
select is((select row(u.role, u.email, u.active, u.initials, u.auth_user_id)::text from public.users u
            where u.id = pg_temp.user_named(pg_temp.org(), 'Dev Owner Two')),
          row('owner', 'owner2@seed.waxworks.test', true, null::text, null::uuid)::text,
  'A-173 - Dev Owner Two: an Owner of WaxWorks Dev, owner2@seed.waxworks.test, active, no initials, auth_user_id null');
select is((select row(u.role, u.email, u.active, u.initials, u.auth_user_id)::text from public.users u
            where u.id = pg_temp.user_named(pg_temp.other_org(), 'Other Owner')),
          row('owner', 'owner@other.waxworks.test', true, null::text, null::uuid)::text,
  'A-173 - Other Owner: the Owner of WaxWorks Other, owner@other.waxworks.test, active, no initials, auth_user_id null');
select is((select row(u.role, u.email, u.initials, u.active)::text from public.users u
            where u.id = pg_temp.user_named(pg_temp.org(), 'Dev Manager Two')),
          row('manager', 'manager2@seed.waxworks.test', 'DT', true)::text,
  'A-173 - Dev Manager Two: a Manager of WaxWorks Dev, manager2@seed.waxworks.test, initials DT, active');
select is((select row(u.role, u.email, u.initials, u.active)::text from public.users u
            where u.id = pg_temp.user_named(pg_temp.other_org(), 'Other Manager')),
          row('manager', 'manager@other.waxworks.test', 'OM', true)::text,
  'A-173 - Other Manager: the Manager of WaxWorks Other, manager@other.waxworks.test, initials OM, active');
select is((select row(s.position, s.store_account_email, s.active)::text from public.stores s where s.id = pg_temp.annex()),
          row(2, 'store2@seed.waxworks.test', true)::text,
  'A-173, O-01 d2 - Seed Records Annex: WaxWorks Dev''s second Store, position 2, store2@seed.waxworks.test, active');
select is((select row(s.position, s.store_account_email, s.active)::text from public.stores s where s.id = pg_temp.other_store()),
          row(1, 'store@other.waxworks.test', true)::text,
  'A-173, O-01 d2 - Other Records: WaxWorks Other''s Store, position 1, store@other.waxworks.test, active');
-- store_create wrote each new Store's configuration (A-112), as for Seed Records.
create function pg_temp.store_config(p_store uuid) returns int[] language sql stable as $$
  select array[(select count(*)::int from public.store_settings x where x.store_id = p_store),
               (select count(*)::int from public.tender_types x where x.store_id = p_store),
               (select count(*)::int from public.currencies x where x.store_id = p_store),
               (select count(*)::int from public.tax_groups x where x.store_id = p_store)]
$$;
select is(pg_temp.store_config(pg_temp.annex()), array[1, 12, 2, 1],
  'A-112, O-01 d2 - store_create wrote Seed Records Annex''s settings, twelve tenders, two currencies and one tax group');
select is(pg_temp.store_config(pg_temp.other_store()), array[1, 12, 2, 1],
  'A-112, O-01 d2 - store_create wrote Other Records''s settings, twelve tenders, two currencies and one tax group');

-- ── Row 3: A-145 — the second Organization through organization_create, as the fabricated row ──
select ok(coalesce((select o.log -> 0 ->> 'action' = 'organization_created'
                       and (o.log -> 0 ->> 'actor_user_id')::uuid = pg_temp.sysadmin()
                       and o.log -> 0 ->> 'principal' = 'sysadmin'
                      from public.organizations o where o.id = pg_temp.other_org()), false),
  'A-145, A-173 - WaxWorks Other''s creation entry is organization_created by the fabricated System Administrator, principal sysadmin');
select ok(coalesce((select (o.log -> 0 -> 'after' ->> 'owner_user_id')::uuid from public.organizations o where o.id = pg_temp.other_org())
          = pg_temp.user_named(pg_temp.other_org(), 'Other Owner'), false),
  'A-145, A-173 - WaxWorks Other''s creation entry names Other Owner, so organization_create wrote both');

-- ── Row 5: A-101, A-170 — the Auth half, for both Organizations ────────────
select is((select count(*)::int from public.stores s
            where s.org_id in (pg_temp.org(), pg_temp.other_org()) and s.auth_user_id is not null), 0,
  'A-101, A-170 - no Store of either seeded Organization has an auth_user_id');
select is((select count(*)::int from public.users u
            where u.org_id in (pg_temp.org(), pg_temp.other_org()) and u.auth_user_id is not null), 0,
  'A-101, A-170 - no User of either seeded Organization has an auth_user_id');
select ok(pg_temp.other_org() is not null and pg_temp.annex() is not null and not exists (select 1 from auth.users),
  'A-101, A-170 - with both new shapes seeded, auth.users holds no row');

-- ── Row 6: E-01 d36, d43 — each Owner's pick ───────────────────────────────
select ok(coalesce((select u.selected_store_id from public.users u where u.id = pg_temp.user_named(pg_temp.org(), 'Dev Owner'))
          = pg_temp.store(), false),
  'E-01 d43, A-170 - Dev Owner''s pick stays Seed Records: the second Store was created on another Owner''s session');
select ok(coalesce((select u.selected_store_id from public.users u where u.id = pg_temp.user_named(pg_temp.org(), 'Dev Owner Two'))
          = pg_temp.annex(), false),
  'E-01 d36, d43 - Dev Owner Two''s pick is Seed Records Annex, the Store they created');
select ok(coalesce((select u.selected_store_id from public.users u where u.id = pg_temp.user_named(pg_temp.other_org(), 'Other Owner'))
          = pg_temp.other_store(), false),
  'E-01 d36, d43 - Other Owner''s pick is Other Records, the Store they created');
select ok(coalesce((select s.log -> 0 ->> 'actor_user_id' from public.stores s where s.id = pg_temp.annex())
          = pg_temp.user_named(pg_temp.org(), 'Dev Owner Two')::text, false),
  'E-01 d43 - Seed Records Annex was created by Dev Owner Two');
select ok(coalesce((select s.log -> 0 ->> 'actor_user_id' from public.stores s where s.id = pg_temp.other_store())
          = pg_temp.user_named(pg_temp.other_org(), 'Other Owner')::text, false),
  'E-01 d43 - Other Records was created by Other Owner');

-- ── Row 7: O-01 d18 — distinct addresses in each Organization, all under .test ──
create function pg_temp.addresses(p_org uuid) returns setof text language sql stable as $$
  select u.email from public.users u where u.org_id = p_org and u.email is not null
  union all
  select s.store_account_email from public.stores s where s.org_id = p_org and s.store_account_email is not null
$$;
select is((select count(*)::int from (select pg_catalog.lower(pg_catalog.btrim(e, E' \t\n\r')) from pg_temp.addresses(pg_temp.org()) e
                                       group by 1 having count(*) > 1) d), 0,
  'O-01 d18 - no two of WaxWorks Dev''s addresses, its new Owner, Manager and store account among them, are equal after trim and case-fold');
select is((select count(*)::int from (select pg_catalog.lower(pg_catalog.btrim(e, E' \t\n\r')) from pg_temp.addresses(pg_temp.other_org()) e
                                       group by 1 having count(*) > 1) d), 0,
  'O-01 d18 - no two of WaxWorks Other''s addresses are equal after trim and case-fold');
select is((select array_agg(e order by e collate "C") from pg_temp.addresses(pg_temp.org()) e),
          array['manager2@seed.waxworks.test', 'manager@seed.waxworks.test', 'owner2@seed.waxworks.test', 'owner@seed.waxworks.test',
                'store2@seed.waxworks.test', 'store@seed.waxworks.test'],
  'O-01 d18 - WaxWorks Dev''s addresses are exactly its two Owners'', its two Managers'' and its two store accounts''');
select is((select array_agg(e order by e collate "C") from pg_temp.addresses(pg_temp.other_org()) e),
          array['manager@other.waxworks.test', 'owner@other.waxworks.test', 'store@other.waxworks.test'],
  'O-01 d18 - WaxWorks Other''s addresses are exactly its Owner''s, its Manager''s and its store account''s');

-- ── Row 8: M-04 d27, d34, d35 — the new Managers and Owners ────────────────
select is((select array_agg(a.store_id) from public.store_assignments a
            where a.user_id = pg_temp.user_named(pg_temp.org(), 'Dev Manager Two')),
          array[pg_temp.annex()], 'M-04 d27, A-173 - Dev Manager Two holds Seed Records Annex only');
select is((select array_agg(a.store_id) from public.store_assignments a
            where a.user_id = pg_temp.user_named(pg_temp.other_org(), 'Other Manager')),
          array[pg_temp.other_store()], 'M-04 d27, A-173 - Other Manager holds Other Records only');
select is((select array_agg(a.user_id) from public.store_assignments a where a.store_id = pg_temp.annex()),
          array[pg_temp.user_named(pg_temp.org(), 'Dev Manager Two')],
  'M-04 d27 - Seed Records Annex is held by Dev Manager Two alone');
select is((select array_agg(u.display_name order by u.display_name) from public.user_pins p join public.users u on u.id = p.user_id
            where u.org_id = pg_temp.other_org()),
          array['Other Manager'], 'M-04 d35 - in WaxWorks Other, Other Manager alone holds a PIN');
select is((select p.set_by from public.user_pins p where p.user_id = pg_temp.user_named(pg_temp.org(), 'Dev Manager Two')), 'owner',
  'M-04 d35, d59 - Dev Manager Two''s PIN was set by an Owner, at user_add');
select is((select p.set_by from public.user_pins p where p.user_id = pg_temp.user_named(pg_temp.other_org(), 'Other Manager')), 'owner',
  'M-04 d35, d59 - Other Manager''s PIN was set by an Owner, at user_add');
select ok(coalesce((select u.log -> 0 ->> 'actor_user_id' from public.users u where u.id = pg_temp.user_named(pg_temp.org(), 'Dev Manager Two'))
          = pg_temp.user_named(pg_temp.org(), 'Dev Owner Two')::text, false),
  'M-04 d30 - Dev Manager Two was added by an Owner of their Organization, Dev Owner Two');
select ok(coalesce((select u.log -> 0 ->> 'actor_user_id' from public.users u where u.id = pg_temp.user_named(pg_temp.other_org(), 'Other Manager'))
          = pg_temp.user_named(pg_temp.other_org(), 'Other Owner')::text, false),
  'M-04 d30 - Other Manager was added by their Organization''s Owner, Other Owner');
select is((select row(u.log -> 0 ->> 'action', u.log -> 0 ->> 'actor_user_id', u.log -> 0 ->> 'principal')::text
             from public.users u where u.id = pg_temp.user_named(pg_temp.org(), 'Dev Owner Two')),
          row('user_added', pg_temp.person('owner@seed.waxworks.test')::text, 'person')::text,
  'M-04 d30, A-173 - Dev Owner Two was added by user_add, by Dev Owner, on a personal session');
-- Both Owners found first, so a missing Owner fails rather than holding nothing.
create function pg_temp.new_owners() returns uuid[] language sql stable as $$
  select array[pg_temp.user_named(pg_temp.org(), 'Dev Owner Two'), pg_temp.user_named(pg_temp.other_org(), 'Other Owner')]
$$;
select ok(array_position(pg_temp.new_owners(), null) is null
          and not exists (select 1 from public.store_assignments a where a.user_id = any(pg_temp.new_owners())),
  'M-04 d34 - Dev Owner Two and Other Owner both exist and neither holds an assignment');
select ok(array_position(pg_temp.new_owners(), null) is null
          and not exists (select 1 from public.user_pins p where p.user_id = any(pg_temp.new_owners())),
  'M-04 d35 - Dev Owner Two and Other Owner both exist and neither holds a PIN');

-- ── Row 9: A-142 — the three Store IDs, in the seed's order ────────────────
select is((select array_agg(row(s.trading_name, s.store_number)::text order by s.store_number) from public.stores s
            where s.id in (pg_temp.store(), pg_temp.annex(), pg_temp.other_store())),
          array[row('Seed Records', 1000001)::text, row('Seed Records Annex', 1000002)::text, row('Other Records', 1000003)::text],
  'A-142 - the seed''s Stores take 1000001, 1000002 and 1000003 in its order: Seed Records, Seed Records Annex, Other Records');

-- ── Row 4: A-101, A-87 — each new block's claims are the hook's ────────────
-- seed.sql's personal-session claims, copied as literals; tests/seed.test.ts holds
-- every personal block of the file equal to one of these, key for key.
create function pg_temp.seed_personal_claims(p_org uuid, p_user uuid) returns jsonb language sql immutable as $$
  select jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', p_org, 'user_id', p_user)
$$;
create function pg_temp.seed_picked_claims(p_org uuid, p_user uuid, p_store uuid) returns jsonb language sql immutable as $$
  select jsonb_build_object('role', 'authenticated', 'principal', 'person', 'org_id', p_org, 'user_id', p_user,
                            'store_id', p_store)
$$;
-- The event Supabase Auth sends when a person signs in by passkey. The seeded Owners
-- have no Auth user (row 5), so each is linked to a fabricated Auth id here — a
-- fixture of this transaction only, undone below and rolled back with it.
create function pg_temp.person_event(p_auth uuid) returns jsonb language sql immutable as $$
  select jsonb_build_object('user_id', p_auth,
           'claims', jsonb_build_object('sub', p_auth, 'role', 'authenticated',
                                        'amr', jsonb_build_array(jsonb_build_object('method', 'passkey'))))
$$;
update public.users set auth_user_id = '00000000-0000-4000-8000-5eed000000b2'
 where id = pg_temp.user_named(pg_temp.org(), 'Dev Owner Two');
update public.users set auth_user_id = '00000000-0000-4000-8000-5eed000000b3'
 where id = pg_temp.user_named(pg_temp.other_org(), 'Other Owner');
-- With the Store each created picked: the shape the block that adds their Manager sets.
select is(pg_temp.principal_shape(authz.access_token_hook(pg_temp.person_event('00000000-0000-4000-8000-5eed000000b2')) -> 'claims'),
          pg_temp.principal_shape(pg_temp.seed_picked_claims(pg_temp.org(), pg_temp.user_named(pg_temp.org(), 'Dev Owner Two'), pg_temp.annex())),
  'A-101, A-87 - the hook, fed Dev Owner Two''s event, issues the claims the seed sets before Dev Manager Two''s user_add');
select is(pg_temp.principal_shape(authz.access_token_hook(pg_temp.person_event('00000000-0000-4000-8000-5eed000000b3')) -> 'claims'),
          pg_temp.principal_shape(pg_temp.seed_picked_claims(pg_temp.other_org(), pg_temp.user_named(pg_temp.other_org(), 'Other Owner'), pg_temp.other_store())),
  'A-101, A-87 - the hook, fed Other Owner''s event, issues the claims the seed sets before Other Manager''s user_add');
-- With no Store picked, as each Owner stood before store_create: the pick cleared
-- inside this transaction only.
update public.users set selected_store_id = null
 where id in (pg_temp.user_named(pg_temp.org(), 'Dev Owner Two'), pg_temp.user_named(pg_temp.other_org(), 'Other Owner'));
select is(pg_temp.principal_shape(authz.access_token_hook(pg_temp.person_event('00000000-0000-4000-8000-5eed000000b2')) -> 'claims'),
          pg_temp.principal_shape(pg_temp.seed_personal_claims(pg_temp.org(), pg_temp.user_named(pg_temp.org(), 'Dev Owner Two'))),
  'A-101, A-87 - the hook, fed Dev Owner Two''s event with no Store picked, issues the claims the seed sets before Seed Records Annex''s store_create');
select is(pg_temp.principal_shape(authz.access_token_hook(pg_temp.person_event('00000000-0000-4000-8000-5eed000000b3')) -> 'claims'),
          pg_temp.principal_shape(pg_temp.seed_personal_claims(pg_temp.other_org(), pg_temp.user_named(pg_temp.other_org(), 'Other Owner'))),
  'A-101, A-87 - the hook, fed Other Owner''s event with no Store picked, issues the claims the seed sets before Other Records''s store_create');
-- The fixtures undone, so nothing below reads them.
update public.users set auth_user_id = null, selected_store_id = pg_temp.annex()
 where id = pg_temp.user_named(pg_temp.org(), 'Dev Owner Two');
update public.users set auth_user_id = null, selected_store_id = pg_temp.other_store()
 where id = pg_temp.user_named(pg_temp.other_org(), 'Other Owner');

-- ── Row 8, integration: each new PIN resolves to its Manager at their Store ──
-- The terminals are fixtures of this test only, rolled back.
insert into public.terminals (id, org_id, store_id, name) values
  ('00000000-0000-0000-5eed-0000000000a2', pg_temp.org(), pg_temp.annex(), 'Seed test till, Annex'),
  ('00000000-0000-0000-5eed-0000000000a3', pg_temp.other_org(), pg_temp.other_store(), 'Seed test till, Other');
select set_config('request.jwt.claims',
  jsonb_build_object('role', 'authenticated', 'principal', 'store', 'org_id', pg_temp.org(), 'store_id', pg_temp.annex())::text, true);
select is((app.manager_authorize_pin(p_pin => '2345', p_terminal_id => '00000000-0000-0000-5eed-0000000000a2',
                                     p_request_id => gen_random_uuid()) ->> 'user_id')::uuid,
          pg_temp.user_named(pg_temp.org(), 'Dev Manager Two'),
  'M-04 d35 - manager_authorize_pin on a store session of Seed Records Annex resolves 2345 to Dev Manager Two');
select set_config('request.jwt.claims',
  jsonb_build_object('role', 'authenticated', 'principal', 'store', 'org_id', pg_temp.other_org(), 'store_id', pg_temp.other_store())::text, true);
select is((app.manager_authorize_pin(p_pin => '3456', p_terminal_id => '00000000-0000-0000-5eed-0000000000a3',
                                     p_request_id => gen_random_uuid()) ->> 'user_id')::uuid,
          pg_temp.user_named(pg_temp.other_org(), 'Other Manager'),
  'M-04 d35 - manager_authorize_pin on a store session of Other Records resolves 3456 to Other Manager');
select set_config('request.jwt.claims', '', true);

select * from finish();
rollback;
