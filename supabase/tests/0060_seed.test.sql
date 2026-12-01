-- M1 seed (D) — what `supabase db reset` leaves behind (docs/build/orders/M1-seed.md).
-- Rows 2, 3, 4, 6, 7, 8, 9, 10, 16, 17 and 19 of the order. Reads the seeded state;
-- writes nothing that survives (the one terminal below is a fixture, rolled back).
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
-- Row 19: the seed's Organization is the one its creation entry says the fabricated
-- System Administrator created, not whichever is named WaxWorks Dev.
create function pg_temp.org() returns uuid language sql stable as $$
  select o.id from public.organizations o
   where o.log -> 0 ->> 'action' = 'organization_created'
     and (o.log -> 0 ->> 'actor_user_id')::uuid = pg_temp.sysadmin()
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
select is((select count(*)::int from public.organizations o
            where o.log -> 0 ->> 'action' = 'organization_created'
              and (o.log -> 0 ->> 'actor_user_id')::uuid = pg_temp.sysadmin()), 1,
  'A-145 - exactly one Organization is seeded: one creation entry names the fabricated System Administrator');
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
select is((select count(*)::int from public.users u where u.org_id = pg_temp.org() and u.role = 'owner'), 1,
  'A-145 - exactly one Owner is seeded');
select is((select row(u.display_name, u.email, u.active, u.initials, u.auth_user_id)::text
             from public.users u where u.org_id = pg_temp.org() and u.role = 'owner'),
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
select is((select count(*)::int from public.stores s where s.org_id = pg_temp.org()), 1, 'A-112 - exactly one Store is seeded');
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
select is((select count(*)::int from public.users u where u.org_id = pg_temp.org()), 3,
  'M-04 d27 - three Users seeded: the Owner, one Manager, one Employee');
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
select is((select count(*)::int from public.user_pins p
             join public.users u on u.id = p.user_id
            where u.org_id = pg_temp.org() and u.role = 'manager'), 1,
  'M-04 d28 - each seeded Manager has a user_pins row');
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

select * from finish();
rollback;
