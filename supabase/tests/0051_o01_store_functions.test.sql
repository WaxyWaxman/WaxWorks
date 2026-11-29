-- O-01 D M1 - store_create and store_account_reset (§6 Identity, both O): their
-- header, their acts and their record. Rows 3, 4, 6-10, 14-16, 17-21 (the values),
-- 23, 24, 30 and 34 of the order.
--   A-4, A-103, A-104, A-107, A-113 - definer, empty search_path, owner, grants; the full M / O header.
--   O-01 d1, A-89 - Owner-only: a Manager is refused by name; an Employee's PIN authorises nothing.
--   A-86   - another Organization's Store is not_found.
--   A-94   - every log entry and every settings row carries request id, terminal and principal.
--   A-119, A-129 - a wrong PIN's record commits; a read-only transaction is refused before any PIN.
--   O-01 d2, A-142, M-06 d47, d70 - the Store ID from one global sequence, the position max + 1.
--   A-112, A-53, §11 - the first shop's settings, written in the same transaction, logged per key (A-52).
--   O-01 d3, d5, d15, d16, d18 - the reset; both logs; a null account; an address held inside the Organization.
--   E-01 d36, d43 - the new Store becomes the Owner's pick on a personal session.
--   A-87, A-91, A-114 - store_create leaves the store account to the Server Action; auth_user_link links it.
begin;
select no_plan();

-- A-115: a test does not rely on the seed having run.
select vault.create_secret('o01-test-pepper-fabricated-not-a-secret', 'pin_pepper')
 where not exists (select 1 from vault.secrets where name = 'pin_pepper');
create function pg_temp.pin_hash(p_pin text) returns text language sql as $$
  select encode(extensions.hmac(p_pin, (select decrypted_secret from vault.decrypted_secrets where name = 'pin_pepper'), 'sha256'), 'hex')
$$;

-- ── The next Store ID (A-142: one global sequence from 1000001). Earlier test
--    files drew numbers from the global sequence and rolled their rows back (a
--    sequence is not transactional), so this file restarts it inside its own
--    transaction, before any Store of its own exists, at the number after the
--    highest Store ID the database holds — 1000001 on a database with no Store,
--    1000002 beside the M1 seed's Store, which took 1000001 (the seed order's
--    rows 13 and 14; supabase/tests/0060_seed.test.sql holds that 1000001).
--    pg_temp.sn(k) is the k-th Store ID this file mints.
create temp table store_number_base as
  select coalesce(max(store_number), 1000000) + 1 as n from public.stores;
do $$ begin
  execute format('alter table public.stores alter column store_number restart with %s', (select n from store_number_base));
end $$;
create function pg_temp.sn(k int) returns int language sql stable as $$
  select n + k - 1 from store_number_base
$$;

-- ── Fixture. Organizations and people written by hand stand in for
--    organization_create and user_add (other orders' functions, tested there). ──
-- Org C: no Store yet. Owner 'CO' Cy Owner (c1), Owner 'CP' Cal Partner (c2).
-- Org D: no Store yet. Owner 'DO' Dot Owner (d1).
insert into public.organizations (id, name) values
  ('00000000-0000-0000-0000-00000000000c', 'Org C'),
  ('00000000-0000-0000-0000-00000000000d', 'Org D');
insert into public.users (id, org_id, role, initials, display_name, email, auth_user_id, passkey_enrolled_at, active) values
  ('00000000-0000-0000-0002-0000000000c1', '00000000-0000-0000-0000-00000000000c', 'owner', null, 'Cy Owner',   'cy@c.test',  '00000000-0000-0000-0009-0000000000c1', now(), true),
  ('00000000-0000-0000-0002-0000000000c2', '00000000-0000-0000-0000-00000000000c', 'owner', null, 'Cal Partner', 'cal@c.test', '00000000-0000-0000-0009-0000000000c2', now(), true),
  ('00000000-0000-0000-0002-0000000000d1', '00000000-0000-0000-0000-00000000000d', 'owner', null, 'Dot Owner',  'dot@d.test', '00000000-0000-0000-0009-0000000000d1', now(), true);

-- Names for the fixture's ids.
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0002-0000000000' || lpad(p, 2, '0'))::uuid
$$;
create function pg_temp.s(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0001-0000000000' || p)::uuid
$$;
create function pg_temp.t(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0003-0000000000' || lpad(p, 2, '0'))::uuid
$$;
create function pg_temp.o(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000000' || p)::uuid
$$;

create temp table ctx (actor uuid, initials text, terminal uuid, mpin text, request uuid);
grant all on ctx to public;
insert into ctx values (null, null, null, null, null);
create temp table ids (k text primary key, id uuid, out jsonb);
grant all on ids to public;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.out(p_k text) returns jsonb language sql stable as $$ select out from ids where k = p_k $$;

-- A store session at a terminal's Store (§5.4's claims as the hook mints them).
create function pg_temp.counter(p_terminal uuid, p_actor uuid, p_initials text, p_mpin text,
                                p_store uuid default null, p_request uuid default null) returns void
language plpgsql as $$
declare v_org uuid; v_store uuid; v_sub uuid;
begin
  -- The claims' Organization is the Store's: a terminal of another Store is the mismatch under test, not the tenant.
  select coalesce((select st.org_id from public.stores st where st.id = p_store), t.org_id), coalesce(p_store, t.store_id)
    into v_org, v_store from public.terminals t where t.id = p_terminal;
  select s.auth_user_id into v_sub from public.stores s where s.id = v_store;
  update ctx set actor = p_actor, initials = p_initials, terminal = p_terminal, mpin = p_mpin, request = p_request;
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_sub, 'principal', 'store',
                                                              'org_id', v_org, 'store_id', v_store)::text, true);
  perform set_config('role', 'authenticated', true);
end
$$;
-- A personal session (E-01 d27): no Store picked unless the person holds one.
create function pg_temp.desk(p_user uuid, p_actor uuid default null, p_request uuid default null) returns void
language plpgsql as $$
declare v_org uuid; v_sub uuid; v_pick uuid;
begin
  select u.org_id, u.auth_user_id, u.selected_store_id into v_org, v_sub, v_pick from public.users u where u.id = p_user;
  update ctx set actor = coalesce(p_actor, p_user), initials = null, terminal = null, mpin = null, request = p_request;
  perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('role', 'authenticated', 'sub', v_sub, 'principal', 'person',
                                                              'org_id', v_org, 'store_id', v_pick, 'user_id', p_user))::text, true);
  perform set_config('role', 'authenticated', true);
end
$$;
-- An enrolment session (A-117): null org_id and store_id; p_org crafts one in.
create function pg_temp.enrolment(p_user uuid, p_org uuid default null) returns void language plpgsql as $$
begin
  update ctx set actor = p_user, initials = null, terminal = null, mpin = null, request = null;
  perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('role', 'authenticated', 'principal', 'enrolment',
                                                              'org_id', p_org, 'user_id', p_user))::text, true);
  perform set_config('role', 'authenticated', true);
end
$$;
create function pg_temp.body(p_code text, p_msg text, p_detail text, p_hint text) returns jsonb language sql as $$
  select jsonb_build_object('code', p_code, 'message', p_msg, 'details', nullif(p_detail, ''), 'hint', nullif(p_hint, ''), 'raised', true)
$$;
create function pg_temp.refusal(p_code text, p_msg text, p_detail text default null) returns jsonb language sql as $$
  select jsonb_build_object('code', p_code, 'message', p_msg, 'details', p_detail, 'hint', null, 'raised', true)
$$;

-- The two, called with the header from ctx; what they returned, or what they raised.
create function pg_temp.create_(p_name text, p_email text) returns jsonb language plpgsql as $$
declare c record; v_code text; v_msg text; v_detail text; v_hint text;
begin
  select * into c from ctx;
  return app.store_create(p_actor_user_id => c.actor, p_actor_initials => c.initials, p_request_id => coalesce(c.request, gen_random_uuid()),
                          p_terminal_id => c.terminal, p_manager_pin => c.mpin,
                          p_trading_name => p_name, p_store_account_email => p_email);
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail, v_hint = pg_exception_hint;
  return pg_temp.body(v_code, v_msg, v_detail, v_hint);
end
$$;
create function pg_temp.reset_(p_store uuid) returns jsonb language plpgsql as $$
declare c record; v_code text; v_msg text; v_detail text; v_hint text;
begin
  select * into c from ctx;
  return app.store_account_reset(p_actor_user_id => c.actor, p_actor_initials => c.initials, p_request_id => coalesce(c.request, gen_random_uuid()),
                                 p_terminal_id => c.terminal, p_manager_pin => c.mpin, p_store_id => p_store);
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail, v_hint = pg_exception_hint;
  return pg_temp.body(v_code, v_msg, v_detail, v_hint);
end
$$;
create function pg_temp.two() returns text[] language sql immutable as $$
  select array['store_create', 'store_account_reset']
$$;
-- Either of the two, by name, with arguments that would succeed for an Owner.
create function pg_temp.call(p_fn text, p_store uuid default null) returns jsonb language plpgsql as $$
begin
  case p_fn
    when 'store_create'        then return pg_temp.create_('Probe Records', 'probe-' || gen_random_uuid() || '@x.test');
    when 'store_account_reset' then return pg_temp.reset_(coalesce(p_store, pg_temp.s('a1')));
  end case;
end
$$;
-- The log entries of a Store or an Organization with a given action.
create function pg_temp.slog(p_store uuid, p_action text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(e order by n), '[]') from public.stores s, jsonb_array_elements(s.log) with ordinality x(e, n)
   where s.id = p_store and e ->> 'action' = p_action
$$;
create function pg_temp.olog(p_org uuid, p_action text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(e order by n), '[]') from public.organizations o, jsonb_array_elements(o.log) with ordinality x(e, n)
   where o.id = p_org and e ->> 'action' = p_action
$$;
-- Everything this order's tables hold, for "nothing was written".
create function pg_temp.snapshot() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'stores', (select coalesce(jsonb_agg(jsonb_build_array(id, log, store_account_email, auth_user_id) order by id), '[]') from public.stores),
    'orgs', (select coalesce(jsonb_agg(jsonb_build_array(id, log) order by id), '[]') from public.organizations),
    'picks', (select coalesce(jsonb_agg(jsonb_build_array(id, selected_store_id, log) order by id), '[]') from public.users),
    'settings', (select count(*) from public.store_settings), 'tenders', (select count(*) from public.tender_types),
    'currencies', (select count(*) from public.currencies), 'groups', (select count(*) from public.tax_groups),
    'settings_log', (select count(*) from public.settings_log))
$$;

-- ── Rows 1, 3, 4: each is a definer function with A-103's full header ──────
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any(pg_temp.two()) and p.prosecdef), 2,
  'A-4 - store_create and store_account_reset each exist once and are security definer');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any(pg_temp.two()) and p.proconfig @> array['search_path=""']), 2,
  'A-103 - each sets search_path to empty');
select is((select array_agg(distinct p.proowner::regrole::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any(pg_temp.two())),
  array['waxworks_app'], 'A-104 - each is owned by waxworks_app');
select is((select array_agg(p.prorettype::regtype::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any(pg_temp.two()) and not p.proretset),
  array['jsonb', 'jsonb'], 'A-119, conventions §3.3 - each returns one jsonb value');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any(pg_temp.two())
              and p.proargnames[1:5] = array['p_actor_user_id', 'p_actor_initials', 'p_request_id', 'p_terminal_id', 'p_manager_pin']),
  array['store_account_reset', 'store_create'],
  'A-113 - both take the full M / O header — neither is a header exception: p_actor_user_id, p_actor_initials, p_request_id, p_terminal_id, p_manager_pin');
select is((select array_agg(p.proargnames[6:] order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = 'store_create'),
  array[array['p_trading_name', 'p_store_account_email']], 'O-01 d2 - store_create takes a trading name and a store account email, and nothing else');
select is((select array_agg(p.proargnames[6:] order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = 'store_account_reset'),
  array[array['p_store_id']], 'O-01 d3 - store_account_reset takes the Store, and nothing else');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any(pg_temp.two())
              and exists (select 1 from unnest(p.proargnames) a where a ~* '(password|secret|p_manager_user_id)')),
  0, 'O-01 d3, conventions §5 - neither takes a password (it never reaches a definer function), nor p_manager_user_id (M-04 d31: resolved, never an input)');
-- Row 4, A-107: each one's own grants.
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any(pg_temp.two())
              and has_function_privilege('authenticated', p.oid, 'execute')
              and not has_function_privilege('anon', p.oid, 'execute')
              and not has_function_privilege('service_role', p.oid, 'execute')
              and not has_function_privilege('sysadmin', p.oid, 'execute')
              and p.proacl is not null
              and not exists (select 1 from aclexplode(p.proacl) a where a.privilege_type = 'EXECUTE' and a.grantee = 0)),
  array['store_account_reset', 'store_create'],
  'A-107 - each: execute granted to authenticated, and not to public, anon, service_role or sysadmin (A-103, A-114, A-90)');

-- ── Row 10: O-01 d2, A-142 — the Store ID and the position ─────────────────
-- E-01 d36: Cy, an Owner whose Organization has no Store, on a personal session with no Store picked.
select pg_temp.desk(pg_temp.u('c1'));
select is(current_setting('request.jwt.claims')::jsonb ? 'store_id', false, 'E-01 d36 - (Cy''s personal session carries no store_id: nothing is picked)');
insert into ids select 'c_first', null, pg_temp.create_('  Spin City Main  ', 'main@c.test');
reset role;
update ids set id = (out ->> 'store_id')::uuid where k = 'c_first';
select is(pg_temp.out('c_first') ->> 'store_number', pg_temp.sn(1)::text,
  'A-142 - the first Store this file creates takes the sequence''s next Store ID (1000001 on a database with no Store)');
select is((pg_temp.out('c_first') ->> 'position')::int, 1, 'O-01 d2 - and position 1 in its Organization');
select is((select array[trading_name, store_account_email] from public.stores where id = pg_temp.id('c_first')),
  array['Spin City Main', 'main@c.test'], 'O-01 d2 - the Store holds the trading name trimmed and the store account email');
select is((select row(active, auth_user_id is null, store_number, position)::text from public.stores where id = pg_temp.id('c_first')),
  row(true, true, pg_temp.sn(1), 1)::text, 'O-01 d2, A-87 - active, no store account linked yet (the Server Action''s, A-91), the next store_number, position 1');
-- Row 10: the return parses as StoreCreateOutput (store_create.ts:18-32).
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.out('c_first')) k),
  array['position', 'settings', 'store_id', 'store_number'], 'O-01 d2 - the return carries store_id, store_number, position and settings, as StoreCreateOutput types it');
select ok(jsonb_typeof(pg_temp.out('c_first') -> 'store_number') = 'string' and pg_temp.out('c_first') ->> 'store_number' ~ '^[0-9]{7}$'
      and jsonb_typeof(pg_temp.out('c_first') -> 'position') = 'number'
      and (pg_temp.out('c_first') ->> 'store_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  'A-142 - the Store ID is returned as seven-digit text, the position as a number, the id as a uuid');
-- Row 14, row 16: the settings object, the fake's FIRST_SHOP_SETTINGS.
select is(pg_temp.out('c_first') -> 'settings',
  '{"province": "AB", "currency": "CAD", "fiscal_year_end": "03-31", "receipt_width": "80mm", "session_lapse_minutes": 5}'::jsonb,
  'A-112, §11 - the return''s settings are {province AB, currency CAD, fiscal_year_end 03-31, receipt_width 80mm, session_lapse_minutes 5}');
-- Row 23: E-01 d36 — the Store Cy created is now his pick.
select is((select selected_store_id from public.users where id = pg_temp.u('c1')), pg_temp.id('c_first'),
  'E-01 d36 - an Owner with no Store, on a personal session: after store_create the new Store is their pick');
-- Row 10: nobody assigned (O-01 d2).
select is((select count(*)::int from public.store_assignments where store_id = pg_temp.id('c_first')), 0,
  'O-01 d2 - store_create writes no store_assignments row: nobody is assigned');

-- A second Organization's first Store takes the next number, and position 1.
select pg_temp.desk(pg_temp.u('d1'));
insert into ids select 'd_first', null, pg_temp.create_('Dot Discs', 'discs@d.test');
reset role;
update ids set id = (out ->> 'store_id')::uuid where k = 'd_first';
select is(array[pg_temp.out('d_first') ->> 'store_number', pg_temp.out('d_first') ->> 'position'], array[pg_temp.sn(2)::text, '1'],
  'A-142 - a second Organization''s first Store takes the next Store ID (one global sequence) and position 1 (per Organization)');

-- Cy's second and third: positions 2 and 3; E-01 d43 — his pick moves each time.
select pg_temp.desk(pg_temp.u('c1'));
insert into ids select 'c_second', null, pg_temp.create_('Spin City Annex', 'annex@c.test');
reset role;
update ids set id = (out ->> 'store_id')::uuid where k = 'c_second';
select is((select selected_store_id from public.users where id = pg_temp.u('c1')), pg_temp.id('c_second'),
  'E-01 d43 - an Owner who already holds a pick moves to the Store they create, on a personal session');
select pg_temp.desk(pg_temp.u('c1'));
insert into ids select 'c_third', null, pg_temp.create_('Spin City Depot', 'depot@c.test');
reset role;
update ids set id = (out ->> 'store_id')::uuid where k = 'c_third';
select is(array[(pg_temp.out('c_second') ->> 'position')::int, (pg_temp.out('c_third') ->> 'position')::int], array[2, 3],
  'A-142 - a third Store of the first Organization takes position 3 after its second: the Organization''s highest plus one');
select is((pg_temp.out('c_third') ->> 'store_number')::int, pg_temp.sn(4),
  'A-142 - (and the fourth Store ID this file mints: the sequence is global, so Org D''s Store took the second between them)');

-- ── The till fixture: Org A with Store A1, Org B with Store B1 (written by hand) ──
--   01 E 'EE' Eve Employee   A1                 no email
--   02 M 'MM' Max Manager    A1   PIN 1111      m@a.test
--   03 O 'OO' Olive Owner    A1   PIN 2222      o@a.test
--   05 M 'DD' Dee Gone       A1   (deactivated) dd@a.test
--   0b M 'BB' Bo Otherorg    B1   PIN 1111      shared@b.test
-- Terminals: T1 at A1; TB at B1.
insert into public.organizations (id, name) values
  ('00000000-0000-0000-0000-00000000000a', 'Org A'),
  ('00000000-0000-0000-0000-00000000000b', 'Org B');
insert into public.stores (id, org_id, trading_name, store_account_email, auth_user_id, position) values
  ('00000000-0000-0000-0001-0000000000a1', '00000000-0000-0000-0000-00000000000a', 'A One', 'a1@a.test', '00000000-0000-0000-0009-0000000000a1', 1),
  ('00000000-0000-0000-0001-0000000000b1', '00000000-0000-0000-0000-00000000000b', 'B One', 'b1@b.test', '00000000-0000-0000-0009-0000000000b1', 1);
insert into public.users (id, org_id, role, initials, display_name, email, auth_user_id, passkey_enrolled_at, active) values
  ('00000000-0000-0000-0002-000000000001', '00000000-0000-0000-0000-00000000000a', 'employee', 'EE', 'Eve Employee', null,            null, null, true),
  ('00000000-0000-0000-0002-000000000002', '00000000-0000-0000-0000-00000000000a', 'manager',  'MM', 'Max Manager',  'm@a.test',      '00000000-0000-0000-0009-000000000002', now(), true),
  ('00000000-0000-0000-0002-000000000003', '00000000-0000-0000-0000-00000000000a', 'owner',    'OO', 'Olive Owner',  'o@a.test',      '00000000-0000-0000-0009-000000000003', now(), true),
  ('00000000-0000-0000-0002-000000000005', '00000000-0000-0000-0000-00000000000a', 'manager',  'DD', 'Dee Gone',     'dd@a.test',     '00000000-0000-0000-0009-000000000005', now(), false),
  ('00000000-0000-0000-0002-00000000000b', '00000000-0000-0000-0000-00000000000b', 'manager',  'BB', 'Bo Otherorg',  'shared@b.test', '00000000-0000-0000-0009-00000000000b', now(), true);
insert into public.store_assignments (org_id, user_id, store_id) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0002-000000000001', '00000000-0000-0000-0001-0000000000a1'),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0002-000000000002', '00000000-0000-0000-0001-0000000000a1'),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0002-000000000003', '00000000-0000-0000-0001-0000000000a1'),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0002-000000000005', '00000000-0000-0000-0001-0000000000a1'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0002-00000000000b', '00000000-0000-0000-0001-0000000000b1');
insert into public.user_pins (org_id, user_id, pin_hash, set_by) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0002-000000000002', pg_temp.pin_hash('1111'), 'owner'),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0002-000000000003', pg_temp.pin_hash('2222'), 'owner'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0002-00000000000b', pg_temp.pin_hash('1111'), 'owner');
insert into public.terminals (id, org_id, store_id, name) values
  ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'Till 1'),
  ('00000000-0000-0000-0003-00000000000b', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0001-0000000000b1', 'Till 1');
update public.users set selected_store_id = '00000000-0000-0000-0001-0000000000a1' where id = '00000000-0000-0000-0002-000000000003';

-- ── Row 3: tenant, then actor, then terminal; then the O question ──────────
create temp table snap0 as select pg_temp.snapshot() as s;
select pg_temp.enrolment(pg_temp.u('03'));
select is((select array_agg(distinct (pg_temp.call(f) - 'raised')::text) from unnest(pg_temp.two()) f),
  array['{"code": "28000", "hint": null, "details": null, "message": "no_tenant"}'],
  'A-103, A-117 - each under an enrolment session''s claims (no org_id) is refused 28000 no_tenant, the header''s first assertion');
reset role;
select pg_temp.enrolment(pg_temp.u('03'), pg_temp.o('a'));
select is((select array_agg(distinct (pg_temp.call(f) - 'raised')::text) from unnest(pg_temp.two()) f),
  array['{"code": "42501", "hint": null, "details": "person", "message": "role_refused"}'],
  'A-103, A-117 - each under enrolment claims crafted to carry an org_id is refused role_refused / person by app_internal.header');
reset role;
select pg_temp.desk(pg_temp.u('03'), pg_temp.u('02'));
select is((select array_agg(distinct pg_temp.call(f) ->> 'message') from unnest(pg_temp.two()) f),
  array['actor_mismatch'], 'A-103, §6 - each on a personal session whose actor is not the session holder: actor_mismatch');
reset role;
select pg_temp.counter(pg_temp.t('1'), pg_temp.u('01'), 'XX', '2222');
select is((select array_agg(distinct pg_temp.call(f) ->> 'message') from unnest(pg_temp.two()) f),
  array['actor_mismatch'], 'A-103 - each at the till with initials that are not the actor''s: actor_mismatch');
reset role;
select pg_temp.counter(pg_temp.t('b'), pg_temp.u('01'), 'EE', '2222', pg_temp.s('a1'));
select is((select array_agg(distinct (pg_temp.call(f) - 'raised')::text) from unnest(pg_temp.two()) f),
  array['{"code": "28000", "hint": null, "details": null, "message": "terminal_mismatch"}'],
  'A-94 - each with a terminal of another Store: 28000 terminal_mismatch');
reset role;
select is((select count(*)::int from public.pin_refusals), 0,
  'A-103 - no_tenant, actor_mismatch and terminal_mismatch each come before any PIN is read: no refusal row was written');
-- O-01 d1, M-04 d30: a Manager's PIN at the till resolves, and is refused by name.
select pg_temp.counter(pg_temp.t('1'), pg_temp.u('01'), 'EE', '1111');
select is((select array_agg(distinct (pg_temp.call(f) - 'raised')::text) from unnest(pg_temp.two()) f),
  array['{"code": "42501", "hint": null, "details": "owner", "message": "role_refused"}'],
  'O-01 d1 - a Manager''s PIN at the till: each refused role_refused / owner (42501) — refused in the function, not hidden by the button');
reset role;
select pg_temp.desk(pg_temp.u('02'));
select is((select array_agg(distinct (pg_temp.call(f) - 'raised')::text) from unnest(pg_temp.two()) f),
  array['{"code": "42501", "hint": null, "details": "owner", "message": "role_refused"}'],
  'O-01 d1, M-04 d31 - a Manager on their own personal session: each refused role_refused / owner');
reset role;
select is((select s from snap0), pg_temp.snapshot(),
  'O-01 d1 - nothing was written by any refusal above: no Store, no settings row, no log entry, no pick');

-- ── Row 7: A-119 — a wrong PIN's record commits; nothing else is written ───
-- O-01 d1: an Employee holds no PIN, so the Employee's own four digits authorise nothing.
select pg_temp.counter(pg_temp.t('1'), pg_temp.u('01'), 'EE', '9999');
select is(pg_temp.call('store_create'),
  '{"code": "28P01", "hint": null, "details": null, "message": "pin_refused"}'::jsonb,
  'A-119, E-01 d26 - a wrong PIN at store_create is RETURNED pin_refused (28P01), naming nobody: its record commits');
select is(pg_temp.call('store_account_reset'),
  '{"code": "28P01", "hint": null, "details": null, "message": "pin_refused"}'::jsonb,
  'A-119 - and at store_account_reset');
reset role;
select is((select count(*)::int from public.pin_refusals where store_id = pg_temp.s('a1') and staff_user_id = pg_temp.u('01')), 2,
  'A-119 - both pin_refusals rows are there after the calls returned: the record the function keeps');
select is((select s from snap0), pg_temp.snapshot(),
  'A-119 - and neither wrong PIN created a Store or logged anything on A1 (store_account_reset''s reset entry included)');
delete from public.pin_refusals;   -- postgres, not a product path: clears the line for what follows

-- ── Row 8: A-129 — a read-only transaction is refused before any PIN is read ──
create function pg_temp.ro(p_fn text) returns jsonb language plpgsql as $$
declare v_code text; v_msg text; v_detail text; v_hint text; v jsonb;
begin
  execute 'set transaction read only';
  v := pg_temp.call(p_fn);
  raise exception 'ro_probe' using detail = v::text;   -- roll back whatever ran
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail, v_hint = pg_exception_hint;
  if v_msg = 'ro_probe' then return v_detail::jsonb; end if;
  return pg_temp.body(v_code, v_msg, v_detail, v_hint);
end
$$;
select pg_temp.counter(pg_temp.t('1'), pg_temp.u('01'), 'EE', '9999');
select is((select array_agg(distinct (pg_temp.ro(f) - 'raised')::text) from unnest(pg_temp.two()) f),
  array['{"code": "25006", "hint": null, "details": null, "message": "read_only"}'],
  'A-129 - each in a read-only transaction on a store session, with a wrong PIN: 25006 read_only');
reset role;
select pg_temp.desk(pg_temp.u('03'));
select is((select array_agg(distinct pg_temp.ro(f) ->> 'message') from unnest(pg_temp.two()) f),
  array['read_only'], 'A-129 - and on a personal session: the guard is on every path (app_internal.header, M-04 D row 12)');
reset role;
select is((select count(*)::int from public.pin_refusals), 0, 'A-129 - no refusal row was written in a read-only transaction');
select is((select current_setting('transaction_read_only')), 'off', 'A-129 - (each probe ran in a subtransaction)');

-- ── Row 9: an Owner at the till of Store A, by PIN, creates for the Organization ──
select pg_temp.counter(pg_temp.t('1'), pg_temp.u('01'), 'EE', '2222', null, '00000000-0000-0000-00aa-000000000001');
insert into ids select 'a_annex', null, pg_temp.create_('A Annex', 'annex@a.test');
reset role;
update ids set id = (out ->> 'store_id')::uuid where k = 'a_annex';
select is(array[pg_temp.out('a_annex') ->> 'position', (select org_id::text from public.stores where id = pg_temp.id('a_annex'))],
  array['2', pg_temp.o('a')::text],
  'O-01 d1, E-01 d27 - an Owner at Store A1''s till, by PIN, creates a Store of the Organization: accepted, position 2');
-- Row 23: on a store session nobody's pick moves.
select is((select array_agg(row(id, selected_store_id)::text order by id) from public.users where id in (pg_temp.u('01'), pg_temp.u('03'))),
  array[row(pg_temp.u('01'), null::uuid)::text, row(pg_temp.u('03'), pg_temp.s('a1'))::text],
  'E-01 d36 - at the till the actor''s and the authorising Owner''s picks are unchanged: the pick is a personal session''s');

-- ── Row 14, 17, 18, 19: the first shop's settings, written with the Store ──
create function pg_temp.ss(p_store uuid) returns public.store_settings language sql stable as $$
  select * from public.store_settings where store_id = p_store
$$;
select is((select count(*)::int from public.store_settings where store_id = pg_temp.id('a_annex')), 1,
  'A-112 - one store_settings row for the new Store, written by store_create in its own transaction');
-- Row 17: the values (§11 "The first real shop's settings").
select is((select row(s.price_ending_minor, s.dead_stock_days, s.stream_aging_days, s.receipt_width, s.drawer_policy, s.fiscal_year_end)::text
             from public.store_settings s where s.store_id = pg_temp.id('a_annex')),
  row(99::bigint, 180, 14, '80mm', 'every_sale', '03-31')::text,
  'A-112, §11, M-06 d44, d40, d41, d50, d25, d64 - price ending .99 (99), dead stock 180 days, stream aging 14 days, receipt 80mm, drawer every Sale, fiscal year end March 31');
select is((select row(s.legal_name, s.address_line1, s.address_line2, s.city, s.province, s.postal_code, s.website)::text
             from public.store_settings s where s.store_id = pg_temp.id('a_annex')),
  row('Hot Wax', '114 10 St NW', null::text, 'Calgary', 'AB', 'T2N 1V3', 'https://hotwaxrecords.ca/')::text,
  'M-06 d46, A-155, §11 - legal name Hot Wax; 114 10 St NW, Calgary, AB T2N 1V3 in the five address columns; website https://hotwaxrecords.ca/');
select is((select s.note_1 from public.store_settings s where s.store_id = pg_temp.id('a_annex')),
  'Hot Wax provides new and used LPs, CDs, cassettes, 10' || U&'\2033' || 's, 7' || U&'\2033' || 's, turntables and turntable supplies. '
  || 'We pride ourselves on our refined collection and deep back catalogue. If you can' || U&'\2019' || 't find what you' || U&'\2019'
  || 're looking for, let us know and we will do our best to track it down!',
  'M-06 d74, §11 - note 1 is the shop''s footer text, byte for byte (its double primes and apostrophes as §11 has them)');
select is((select array[s.refund_policy, s.note_2, s.phone, s.email, s.logo_path, s.discogs, s.instagram, s.facebook, s.tiktok, s.bandcamp]
             from public.store_settings s where s.store_id = pg_temp.id('a_annex')),
  array[null, null, null, null, null, null, null, null, null, null]::text[],
  'M-06 d74, d78, §11 - refund policy, note 2, phone, email, logo and the five social fields null: §11 records none');
select is((select s.receipt_layout from public.store_settings s where s.store_id = pg_temp.id('a_annex')),
  '{"header": [{"element": "logo", "on": false}, {"element": "trading_name", "on": true}, {"element": "address", "on": true},
               {"element": "phone", "on": false}, {"element": "email", "on": false}, {"element": "website", "on": true}],
    "footer": [{"element": "refund_policy", "on": false}, {"element": "note_1", "on": true}, {"element": "note_2", "on": false},
               {"element": "discogs", "on": false}, {"element": "instagram", "on": false}, {"element": "facebook", "on": false},
               {"element": "tiktok", "on": false}, {"element": "bandcamp", "on": false}]}'::jsonb,
  'M-06 d77, A-156 - the arrangement is d77''s order, each element on where it has a value: trading name, address and website above, note 1 below');
-- Row 16: A-50.
select is((select s.session_lapse_seconds from public.store_settings s where s.store_id = pg_temp.id('a_annex')), 300,
  'A-50, M-06 d45 - the new Store''s session_lapse_seconds = 300');
select is((pg_temp.out('a_annex') -> 'settings' ->> 'session_lapse_minutes')::int, 5,
  'A-50 - and the return''s session_lapse_minutes = 5');
-- Row 18: the eleven tenders, all active.
select is((select array_agg(row(t.name, t.behavior, t.active)::text order by t.name) from public.tender_types t where t.store_id = pg_temp.id('a_annex')),
  (select array_agg(row(n, b::public.tender_behavior, true)::text order by n) from (values
     ('Cash', 'cash'), ('Debit', 'card'), ('Visa', 'card'), ('Mastercard', 'card'), ('Amex', 'card'),
     ('Cheque', 'card'), ('E-transfer', 'card'), ('On account', 'store_credit'), ('Gift card', 'gift_card'),
     ('Pay-out', 'payout'), ('Used credit', 'used_credit'), ('Cash rounding', 'rounding')) v(n, b)),
  'M-06 d22, d23, d26, d72, §11 - the new Store has exactly the first shop''s tenders by name and behaviour, each active, and nothing else');
select is((select count(*)::int from public.tender_types t where t.store_id = pg_temp.id('a_annex') and t.behavior = 'rounding'), 1,
  'A-157 - exactly one rounding tender');
select is((select count(*)::int from public.tender_types t where t.store_id = pg_temp.id('a_annex') and t.behavior = 'card'), 6,
  'M-06 d22, d72 - six share card (Debit, Visa, Mastercard, Amex, Cheque, E-transfer): no behaviour is added');
-- Row 19: the currencies and the tax group.
select is((select array_agg(row(c.code, c.rate_ppm, c.rate_set_on = (now() at time zone 'America/Edmonton')::date, c.active)::text order by c.code) from public.currencies c where c.store_id = pg_temp.id('a_annex')),
  array[row('CAD', 1000000::bigint, true, true)::text, row('USD', 1300000::bigint, true, true)::text],
  'M-06 d33, d34, d59, d61, A-158, §11 - exactly CAD (1000000, one to one) and USD (1300000: 1.3 CAD per USD), both active, last set the Edmonton day store_create ran (A-162)');
select is((select c.code from public.store_settings s join public.currencies c on c.id = s.home_currency_id where s.store_id = pg_temp.id('a_annex')), 'CAD',
  'M-06 d34 - CAD is the home currency store_settings points at');
select is((select array_agg(row(g.name, g.short_name, g.active)::text) from public.tax_groups g where g.store_id = pg_temp.id('a_annex')),
  array[row('Alberta', 'AB', true)::text], 'M-06 d14, §11 - one tax group, Alberta / AB, active');
select is((select g.short_name from public.store_settings s join public.tax_groups g on g.id = s.default_tax_group_id where s.store_id = pg_temp.id('a_annex')), 'AB',
  'M-06 d14 - which store_settings.default_tax_group_id references');
select is(to_regclass('public.tax_group_cells'), null, 'A-53 - no tax_group_cells: tax types, product tax codes and cells are M2''s');

-- ── Row 37: A-164 (amending row 15's A-52 form) — every key written, by its column alone ──
select is((select array_agg(l.key order by l.key) from public.settings_log l where l.store_id = pg_temp.id('a_annex') and l.record_id is null),
  (select array_agg(c.column_name::text order by c.column_name) from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'store_settings'
      and c.column_name not in ('org_id', 'store_id', 'request_id', 'terminal_id', 'principal')),
  'A-164 - a settings_log row for every store_settings column store_create writes, null values included, keyed by the column alone (the keys and correlation columns excepted)');
select is((select count(*)::int from public.settings_log l where l.store_id = pg_temp.id('a_annex') and l.key like 'store_settings.%'), 0,
  'A-164 - no key begins store_settings.');
select is((select l.after from public.settings_log l where l.store_id = pg_temp.id('a_annex') and l.key = 'receipt_layout'),
  (select s.receipt_layout from public.store_settings s where s.store_id = pg_temp.id('a_annex')),
  'A-164, A-156 - the receipt_layout row: before null, after the arrangement written');
select is((select array[l.before is null, l.after = 'null'::jsonb] from public.settings_log l where l.store_id = pg_temp.id('a_annex') and l.key = 'phone'),
  array[true, true], 'A-164 - the phone row: before null, after JSON null (a key null at creation still begins its history)');
select is((select count(*)::int from public.settings_log l where l.store_id = pg_temp.id('a_annex') and l.after = 'null'::jsonb), 11,
  'A-164 - eleven keys are written null: address_line2, phone, email, logo_path, refund_policy, note_2 and the five social fields');

-- ── Row 35: A-162 — the day the database derives is Edmonton's, not the server's ──
-- The clock cannot be moved inside a test transaction, so store_create derives its
-- day through app_internal.store_day(now()), asserted here at chosen instants and
-- structurally in 0052 (store_create passes pg_catalog.now(); no current_date).
select is(app_internal.store_day('2026-11-29 01:30:00+00'), '2026-11-28'::date,
  'A-162 - at 01:30Z on 29 November it is still 28 November in Edmonton (MST, UTC-7): store_day gives the 28th, where UTC''s current_date gives the 29th');
select is(app_internal.store_day('2026-11-29 07:00:00+00'), '2026-11-29'::date,
  'A-162 - at 07:00Z (midnight MST) the Edmonton day turns over');
select is(app_internal.store_day('2026-07-01 05:30:00+00'), '2026-06-30'::date,
  'A-162 - in summer (MDT, UTC-6) 05:30Z is still 30 June in Edmonton');
set local timezone = 'Pacific/Kiritimati';
select is(app_internal.store_day('2026-11-29 01:30:00+00'), '2026-11-28'::date,
  'A-162 - and the session''s TimeZone does not move it (Kiritimati, UTC+14)');
reset timezone;

select is((select array_agg(l.key || ':' || n order by l.key) from (select key, count(*) n from public.settings_log
            where store_id = pg_temp.id('a_annex') and record_id is not null group by key) l),
  array['currencies:2', 'tax_groups:1', 'tender_types:12'],
  'A-164 - and one per configuration row written, keyed by its table with record_id set: two currencies, one tax group, the tenders');
select is((select count(*)::int from public.settings_log l
            left join public.tender_types t on t.id = l.record_id left join public.currencies c on c.id = l.record_id left join public.tax_groups g on g.id = l.record_id
            where l.store_id = pg_temp.id('a_annex') and l.record_id is not null
              and coalesce(t.store_id, c.store_id, g.store_id) is distinct from pg_temp.id('a_annex')), 0,
  'A-52 - each configuration row''s entry names that row of the new Store (record_id)');
select is((select count(*)::int from public.settings_log l where l.store_id = pg_temp.id('a_annex')
            and (l.before is not null or l.after is null or l.actor_user_id is distinct from pg_temp.u('01') or l.manager_user_id is distinct from pg_temp.u('03'))), 0,
  'A-52, M-04 d4 - every entry is before null, after the value, the actor Eve (whose staff session it was) and the authoriser Olive (whose PIN)');
select is((select l.after from public.settings_log l where l.store_id = pg_temp.id('a_annex') and l.key = 'session_lapse_seconds'), '300'::jsonb,
  'A-52, A-164 - (e.g. session_lapse_seconds: before null, after 300)');
-- Row 6: A-94 on each settings row and each settings_log row.
select is((select count(*)::int from (
            select request_id, terminal_id, principal from public.settings_log where store_id = pg_temp.id('a_annex')
            union all select request_id, terminal_id, principal from public.store_settings where store_id = pg_temp.id('a_annex')
            union all select request_id, terminal_id, principal from public.tender_types where store_id = pg_temp.id('a_annex')
            union all select request_id, terminal_id, principal from public.currencies where store_id = pg_temp.id('a_annex')
            union all select request_id, terminal_id, principal from public.tax_groups where store_id = pg_temp.id('a_annex')) x
            where x.request_id is distinct from '00000000-0000-0000-00aa-000000000001' or x.terminal_id is distinct from pg_temp.t('1')
               or x.principal is distinct from 'store'), 0,
  'A-94 - on a store session every settings row and settings_log row carries the request id, the terminal (A1''s Till 1) and principal store');

-- ── Row 21, 30: both logs, one entry each, agreeing; both names recorded ───
select is(jsonb_array_length(pg_temp.slog(pg_temp.id('a_annex'), 'store_created')), 1, 'O-01 d5 - store_create writes exactly one store_created entry to stores.log');
select is(jsonb_array_length(pg_temp.olog(pg_temp.o('a'), 'store_created')), 1, 'O-01 d16 - and exactly one to organizations.log');
select is((pg_temp.slog(pg_temp.id('a_annex'), 'store_created') -> 0) - 'at',
  jsonb_build_object('action', 'store_created', 'actor_user_id', pg_temp.u('01'), 'manager_user_id', pg_temp.u('03'),
                     'request_id', '00000000-0000-0000-00aa-000000000001', 'terminal_id', pg_temp.t('1'), 'principal', 'store',
                     'before', null, 'after', jsonb_build_object('trading_name', 'A Annex', 'store_number', pg_temp.out('a_annex') ->> 'store_number',
                                                                 'position', 2, 'store_account_email', 'annex@a.test')),
  'O-01 d5, M-04 d4, A-94 - stores.log: store_created, actor Eve and authoriser Olive, the request, terminal and principal, after {trading_name, store_number, position, store_account_email}');
select is((pg_temp.olog(pg_temp.o('a'), 'store_created') -> 0) - 'at',
  jsonb_build_object('action', 'store_created', 'actor_user_id', pg_temp.u('01'), 'manager_user_id', pg_temp.u('03'),
                     'request_id', '00000000-0000-0000-00aa-000000000001', 'terminal_id', pg_temp.t('1'), 'principal', 'store',
                     'before', null, 'after', jsonb_build_object('store_id', pg_temp.id('a_annex'), 'trading_name', 'A Annex',
                                                                 'store_number', pg_temp.out('a_annex') ->> 'store_number', 'position', 2)),
  'O-01 d16 - organizations.log: the same act, naming the Store by id, trading name, Store ID and position — the two entries agree');
select ok((pg_temp.slog(pg_temp.id('a_annex'), 'store_created') -> 0 ->> 'at') = (pg_temp.olog(pg_temp.o('a'), 'store_created') -> 0 ->> 'at'),
  'O-01 d16 - (and at the same timestamp: one act)');
-- On a personal session: the Owner twice, terminal null.
select is((pg_temp.slog(pg_temp.id('c_first'), 'store_created') -> 0) - 'at' - 'request_id' - 'after',
  jsonb_build_object('action', 'store_created', 'actor_user_id', pg_temp.u('c1'), 'manager_user_id', pg_temp.u('c1'),
                     'terminal_id', null, 'principal', 'person', 'before', null),
  'M-04 d31, A-94 - on a personal session the Owner is actor and authoriser, the terminal null, principal person');
select is((select count(*)::int from public.settings_log where store_id = pg_temp.id('c_first')
            and (actor_user_id is distinct from pg_temp.u('c1') or manager_user_id is distinct from pg_temp.u('c1')
                 or terminal_id is not null or principal is distinct from 'person' or request_id is null)), 0,
  'A-94 - and its settings_log rows carry the request id, a null terminal and principal person, the Owner twice');

-- ── Row 24: A-87, A-91, A-114 — the store account is the Server Action's ───
select is((select auth_user_id from public.stores where id = pg_temp.id('a_annex')), null,
  'A-87, A-91 - after store_create the Store''s auth_user_id is null: D writes nothing to Auth');
-- The Server Action's write-back under the service role (A-91, A-114); the role is put back before it returns.
create function pg_temp.link_store(p_store uuid, p_auth uuid) returns jsonb language plpgsql as $$
declare v jsonb; v_code text; v_msg text; v_detail text; v_hint text;
begin
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
  perform set_config('role', 'service_role', true);
  begin
    v := app.auth_user_link(p_kind => 'store', p_row_id => p_store, p_auth_user_id => p_auth, p_request_id => gen_random_uuid());
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    v := pg_temp.body(v_code, v_msg, v_detail, v_hint);
  end;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$$;
select ok(not (pg_temp.link_store(pg_temp.id('a_annex'), '00000000-0000-0000-0009-0000000000a9') ? 'code'),
  'A-114 - auth_user_link(''store'', new Store, Auth user) links the store account the Server Action created');
select is((select auth_user_id from public.stores where id = pg_temp.id('a_annex')), '00000000-0000-0000-0009-0000000000a9'::uuid,
  'A-91 - the new Store is linked');
select is((select (authz.access_token_hook(jsonb_build_object('user_id', '00000000-0000-0000-0009-0000000000a9', 'authentication_method', 'password',
              'claims', jsonb_build_object('sub', '00000000-0000-0000-0009-0000000000a9', 'role', 'authenticated', 'aud', 'authenticated',
                                           'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1))))) -> 'claims')
            - 'sub' - 'role' - 'aud' - 'amr'),
  jsonb_build_object('principal', 'store', 'org_id', pg_temp.o('a'), 'store_id', pg_temp.id('a_annex')),
  'A-87, A-130 - the hook mints principal store, the Organization and the new Store for its store account (0012''s store path)');
select is(pg_temp.link_store(pg_temp.id('a_annex'), '00000000-0000-0000-0009-0000000000a8') - 'raised' - 'hint',
  '{"code": "WX409", "message": "invalid_state", "details": "linked"}'::jsonb,
  'A-128 - a second link of the same Store is invalid_state / linked');

-- ── Row 20: O-01 d3 — store_account_reset, the D half ──────────────────────
create temp table snap_reset as select pg_temp.snapshot() as s;
select pg_temp.counter(pg_temp.t('1'), pg_temp.u('01'), 'EE', '2222', null, '00000000-0000-0000-00aa-000000000002');
select is(pg_temp.reset_(pg_temp.id('a_annex')),
  jsonb_build_object('store_id', pg_temp.id('a_annex'), 'store_account_email', 'annex@a.test', 'auth_user_id', '00000000-0000-0000-0009-0000000000a9'),
  'O-01 d3, A-91 - store_account_reset returns store_id, store_account_email and auth_user_id for the Server Action (StoreAccountResetOutput)');
reset role;
select is((pg_temp.slog(pg_temp.id('a_annex'), 'store_account_reset') -> 0) - 'at',
  jsonb_build_object('action', 'store_account_reset', 'actor_user_id', pg_temp.u('01'), 'manager_user_id', pg_temp.u('03'),
                     'request_id', '00000000-0000-0000-00aa-000000000002', 'terminal_id', pg_temp.t('1'), 'principal', 'store'),
  'O-01 d3, d5, A-93 - stores.log: store_account_reset, naming the actor and the authoriser, carrying no value (logged as changed, never as a value)');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.slog(pg_temp.id('a_annex'), 'store_account_reset') -> 0) k),
  array['action', 'actor_user_id', 'at', 'manager_user_id', 'principal', 'request_id', 'terminal_id'],
  'O-01 d3 - (the entry has no before, no after: no password-shaped field)');
select is((select array_agg(x order by x) from (
            select 'stores:' || s.id as x from public.stores s join snap_reset r on true
             where s.log is distinct from (select e -> 1 from jsonb_array_elements(r.s -> 'stores') e where (e ->> 0)::uuid = s.id)) y),
  array['stores:' || pg_temp.id('a_annex')], 'O-01 d3 - the reset wrote to the one Store''s log and nowhere else');
-- O-01 d15: a Store with no linked account — accepted, a null account.
select pg_temp.desk(pg_temp.u('c1'));
select is(pg_temp.reset_(pg_temp.id('c_first')),
  jsonb_build_object('store_id', pg_temp.id('c_first'), 'store_account_email', 'main@c.test', 'auth_user_id', null),
  'O-01 d15 - store_account_reset on a Store with no linked account accepts and returns a null auth_user_id, so the Server Action creates the account');
reset role;
select is(jsonb_array_length(pg_temp.slog(pg_temp.id('c_first'), 'store_account_reset')), 1, 'O-01 d15 - (and logs the reset)');
-- Row 2: A-86 — another Organization's Store is not_found, and nothing is written.
create temp table snap_b as select pg_temp.snapshot() as s;
select pg_temp.desk(pg_temp.u('03'));
select is(pg_temp.reset_(pg_temp.s('b1')), pg_temp.refusal('WX404', 'not_found'),
  'A-86 - store_account_reset given another Organization''s Store id refuses not_found (WX404)');
select is(pg_temp.reset_(gen_random_uuid()), pg_temp.refusal('WX404', 'not_found'), 'A-86 - (and an unknown id the same)');
reset role;
select is((select s from snap_b), pg_temp.snapshot(), 'A-86 - and writes nothing: Store B1''s log is untouched');

-- ── Row 34: O-01 d18 — an address held inside the Organization, refused first ──
create temp table snap_18 as select pg_temp.snapshot() as s;
create temp table pos_18 as select coalesce(max(position), 0) + 1 as next from public.stores where org_id = pg_temp.o('a');
select pg_temp.desk(pg_temp.u('03'));
select is(pg_temp.create_('Clash One', '  O@A.TEST  '), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18 - store_create refuses the Owner''s own email, in other case and with surrounding spaces (a raw call): 22023 invalid_input / p_store_account_email');
select is(pg_temp.create_('Clash Two', 'dd@a.test'), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18 - a deactivated Manager''s email: refused the same (their Auth user remains, A-132)');
select is(pg_temp.create_('Clash Three', 'Annex@A.test'), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18 - another Store''s store account email: refused the same');
select is(pg_temp.create_('Clash Four', 'o@a.test' || chr(9)), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18 - the Owner''s email with a trailing tab: refused the same (trim is space, tab, line feed, carriage return — conventions §5)');
reset role;
select is((select s from snap_18), pg_temp.snapshot(),
  'O-01 d18 - stores, stores.log, organizations.log, settings_log and every settings table unchanged by the refusals');
select pg_temp.desk(pg_temp.u('03'));
insert into ids select 'a_next', null, pg_temp.create_('A Next', 'shared@b.test');
reset role;
select is((pg_temp.out('a_next') ->> 'position')::int, (select next from pos_18),
  'O-01 d18, A-142 - the next creation takes the position the refused ones would have: a refusal uses no position');
select ok(pg_temp.out('a_next') ? 'store_id',
  'O-01 d18, A-86 - an address held only by a person of another Organization (Bo, Org B) is accepted: only the Organization''s own rows are checked');
-- O-01 d2's arguments, checked by the database (the wrapper's checks are ergonomics, A-98).
select pg_temp.desk(pg_temp.u('03'));
select is(pg_temp.create_('   ', 'blank@a.test'), pg_temp.refusal('22023', 'invalid_input', 'p_trading_name'),
  'O-01 d2 - a trading name blank after trim: invalid_input / p_trading_name');
select is(pg_temp.create_('No Address', 'not-an-address'), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d2 - a store account email that is not an address: invalid_input / p_store_account_email');
select is(pg_temp.create_('No Address', null), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d2 - none at all: the same');
reset role;

-- ── Row 21: no password-shaped value in either log ─────────────────────────
select is((select count(*)::int from (
            select e from public.stores s, jsonb_array_elements(s.log) e
            union all select e from public.organizations o, jsonb_array_elements(o.log) e) x
            where x.e::text ~* '(password|passwd|secret|pin_hash|"pin"|token)'), 0,
  'O-01 d3, d5, A-93 - a sweep of stores.log and organizations.log finds no password-shaped key or value');

select * from finish();
rollback;
