-- O-01 D M1 - store_account_email_set (§6 Identity, S; A-159): a System
-- Administrator corrects the store account email of a Store that has no store
-- account yet. Rows 33 and 34 of the order.
--   A-90, A-103, A-107, A-113 - definer, empty search_path, owner; execute to sysadmin alone; the S header.
--   A-159, O-01 d17 - only while unlinked: once linked, invalid_state / linked; both logs; no Auth call.
--   O-01 d18 - an address held inside the Store's Organization is refused first, the Store itself excepted.
--   O-01 d15 - the Owner's reset then returns the corrected address and a null account.
begin;
select no_plan();

select vault.create_secret('o01-test-pepper-fabricated-not-a-secret', 'pin_pepper')
 where not exists (select 1 from vault.secrets where name = 'pin_pepper');

-- ── Fixture. Written by hand: system_administrators as A-110 has it (never by a
--    function), the rest standing in for organization_create, user_add and
--    store_create (other files' and other orders' subjects). ─────────────────
-- System Administrators: f1 Sam (active), f2 Ivy (inactive).
-- Org A: Owner 'OO' Olive (o@a.test), Manager 'DD' Dee (deactivated, dd@a.test);
--        Stores A1 (unlinked, wrong@a.test), A2 (linked, a2@a.test), A3 (unlinked, a3@a.test).
-- Org B: Manager 'BB' Bo (shared@b.test); Store B1 (unlinked, b1@b.test).
insert into public.system_administrators (auth_user_id, name, active, deactivated_at) values
  ('00000000-0000-0000-0009-0000000000f1', 'Sam Sysadmin', true,  null),
  ('00000000-0000-0000-0009-0000000000f2', 'Ivy Inactive', false, now());
insert into public.organizations (id, name) values
  ('00000000-0000-0000-0000-00000000000a', 'Org A'),
  ('00000000-0000-0000-0000-00000000000b', 'Org B');
insert into public.stores (id, org_id, trading_name, store_account_email, auth_user_id, position) values
  ('00000000-0000-0000-0001-0000000000a1', '00000000-0000-0000-0000-00000000000a', 'A One',   'wrong@a.test', null, 1),
  ('00000000-0000-0000-0001-0000000000a2', '00000000-0000-0000-0000-00000000000a', 'A Two',   'a2@a.test', '00000000-0000-0000-0009-0000000000a2', 2),
  ('00000000-0000-0000-0001-0000000000a3', '00000000-0000-0000-0000-00000000000a', 'A Three', 'a3@a.test', null, 3),
  ('00000000-0000-0000-0001-0000000000b1', '00000000-0000-0000-0000-00000000000b', 'B One',   'b1@b.test', null, 1);
insert into public.users (id, org_id, role, initials, display_name, email, auth_user_id, passkey_enrolled_at, active) values
  ('00000000-0000-0000-0002-000000000003', '00000000-0000-0000-0000-00000000000a', 'owner',   'OO', 'Olive Owner', 'o@a.test',      '00000000-0000-0000-0009-000000000003', now(), true),
  ('00000000-0000-0000-0002-000000000005', '00000000-0000-0000-0000-00000000000a', 'manager', 'DD', 'Dee Gone',    'dd@a.test',     '00000000-0000-0000-0009-000000000005', now(), false),
  ('00000000-0000-0000-0002-00000000000b', '00000000-0000-0000-0000-00000000000b', 'manager', 'BB', 'Bo Otherorg', 'shared@b.test', '00000000-0000-0000-0009-00000000000b', now(), true);
insert into public.store_assignments (org_id, user_id, store_id) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0002-000000000005', '00000000-0000-0000-0001-0000000000a1'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0002-00000000000b', '00000000-0000-0000-0001-0000000000b1');
-- ── end fixture ─────────────────────────────────────────────────────────────

create function pg_temp.sys(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0009-0000000000' || p)::uuid
$$;
create function pg_temp.s(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0001-0000000000' || p)::uuid
$$;
create function pg_temp.o(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-00000000000' || p)::uuid
$$;
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0002-0000000000' || lpad(p, 2, '0'))::uuid
$$;

-- Who is calling: the Postgres role PostgREST would select, and §5.4's claims.
create temp table ctx (role text, claims jsonb);
insert into ctx values (null, null);
create function pg_temp.as_(p_role text, p_principal text, p_sub uuid, p_org uuid default null, p_store uuid default null, p_user uuid default null)
returns void language sql as $$
  update ctx set role = p_role,
                 claims = jsonb_strip_nulls(jsonb_build_object('role', coalesce(p_role, 'postgres'), 'sub', p_sub, 'principal', p_principal,
                                                               'org_id', p_org, 'store_id', p_store, 'user_id', p_user))
$$;
create function pg_temp.as_sysadmin(p_sub uuid) returns void language sql as $$
  select pg_temp.as_('sysadmin', 'sysadmin', p_sub)
$$;
-- Runs one statement under ctx's role and claims; what it returned, or what it
-- raised as conventions §5's body. The role is put back before it returns.
create function pg_temp.run(p_sql text) returns jsonb language plpgsql as $$
declare c record; v jsonb; v_code text; v_msg text; v_detail text;
begin
  select * into c from ctx;
  perform set_config('request.jwt.claims', coalesce(c.claims::text, ''), true);
  perform set_config('role', coalesce(c.role, 'none'), true);
  begin
    execute p_sql into v;
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
    v := jsonb_build_object('code', v_code, 'message', v_msg, 'details', nullif(v_detail, ''));
  end;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$$;
create function pg_temp.set_(p_actor uuid, p_store uuid, p_email text) returns jsonb language sql as $$
  select pg_temp.run(format('select app.store_account_email_set(p_actor_user_id => %L::uuid, p_request_id => %L::uuid, p_store_id => %L::uuid, p_store_account_email => %L)',
                            p_actor, '00000000-0000-0000-00bb-000000000001', p_store, p_email))
$$;
create function pg_temp.refusal(p_code text, p_msg text, p_detail text default null) returns jsonb language sql immutable as $$
  select jsonb_build_object('code', p_code, 'message', p_msg, 'details', p_detail)
$$;
create function pg_temp.snapshot() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'stores', (select jsonb_agg(jsonb_build_array(id, store_account_email, auth_user_id, log) order by id) from public.stores),
    'orgs', (select jsonb_agg(jsonb_build_array(id, log) order by id) from public.organizations))
$$;
create function pg_temp.slog(p_store uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(e order by n), '[]') from public.stores s, jsonb_array_elements(s.log) with ordinality x(e, n)
   where s.id = p_store and e ->> 'action' = 'store_account_email_set'
$$;
create function pg_temp.olog(p_org uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(e order by n), '[]') from public.organizations o, jsonb_array_elements(o.log) with ordinality x(e, n)
   where o.id = p_org and e ->> 'action' = 'store_account_email_set'
$$;

-- ── Row 33: the S header — definer, empty search_path, owner, grants (A-90, A-103, A-107) ──
select has_function('app', 'store_account_email_set', array['uuid', 'uuid', 'uuid', 'text'],
  'A-159 - app.store_account_email_set(p_actor_user_id, p_request_id, p_store_id, p_store_account_email) exists');
select is((select array[p.prosecdef::text, (p.proconfig @> array['search_path=""'])::text, p.proowner::regrole::text, p.prorettype::regtype::text]
             from pg_proc p where p.oid = 'app.store_account_email_set(uuid, uuid, uuid, text)'::regprocedure),
  array['true', 'true', 'waxworks_app', 'jsonb'],
  'A-4, A-103, A-104 - security definer, search_path empty, owned by waxworks_app, returning one jsonb');
select is((select p.proargnames from pg_proc p where p.oid = 'app.store_account_email_set(uuid, uuid, uuid, text)'::regprocedure),
  array['p_actor_user_id', 'p_request_id', 'p_store_id', 'p_store_account_email'],
  'A-113 - the S header: p_actor_user_id and p_request_id, and no initials, terminal or PIN');
select ok(has_function_privilege('sysadmin', 'app.store_account_email_set(uuid, uuid, uuid, text)', 'execute')
      and not has_function_privilege('authenticated', 'app.store_account_email_set(uuid, uuid, uuid, text)', 'execute')
      and not has_function_privilege('anon', 'app.store_account_email_set(uuid, uuid, uuid, text)', 'execute')
      and not has_function_privilege('service_role', 'app.store_account_email_set(uuid, uuid, uuid, text)', 'execute')
      and not exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                       where p.oid = 'app.store_account_email_set(uuid, uuid, uuid, text)'::regprocedure and a.privilege_type = 'EXECUTE' and a.grantee = 0),
  'A-107, A-90 - execute granted to sysadmin, and not to authenticated, anon, service_role or public');

-- Who may not call it (the snapshot holds that each refusal writes nothing).
create temp table snap0 as select pg_temp.snapshot() as s;
-- An Owner's personal session: the authenticated role holds no grant.
select pg_temp.as_('authenticated', 'person', pg_temp.sys('03'), pg_temp.o('a'), null, pg_temp.u('03'));
select is(pg_temp.set_(pg_temp.u('03'), pg_temp.s('a1'), 'right@a.test') ->> 'code', '42501',
  'A-90, O-01 d17 - an Owner''s call is refused (42501): the correction is a System Administrator''s, not an Owner''s');
-- A store session: the same role, no grant.
select pg_temp.as_('authenticated', 'store', pg_temp.sys('a1'), pg_temp.o('a'), pg_temp.s('a1'));
select is(pg_temp.set_(pg_temp.sys('a1'), pg_temp.s('a1'), 'right@a.test') ->> 'code', '42501',
  'A-90 - a store session''s call is refused (42501)');
-- The service role (A-114: it opens auth_user_link alone).
select pg_temp.as_('service_role', null, null);
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a1'), 'right@a.test') ->> 'code', '42501',
  'A-114 - the service role''s call is refused (42501)');
-- A sysadmin session naming another actor; an inactive System Administrator.
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f2'), pg_temp.s('a1'), 'right@a.test'), pg_temp.refusal('28000', 'actor_mismatch'),
  'A-113 - a sysadmin session naming another actor: actor_mismatch (28000)');
select pg_temp.as_sysadmin(pg_temp.sys('f2'));
select is(pg_temp.set_(pg_temp.sys('f2'), pg_temp.s('a1'), 'right@a.test'), pg_temp.refusal('42501', 'role_refused', 'sysadmin'),
  'A-110 - an inactive System Administrator: role_refused / sysadmin');
-- The sysadmin principal's claim on the authenticated role (the hook never mints it so): refused by the principal check.
select pg_temp.as_('sysadmin', 'person', pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a1'), 'right@a.test'), pg_temp.refusal('42501', 'role_refused', 'sysadmin'),
  'A-90, A-113 - the sysadmin role without principal sysadmin: role_refused / sysadmin');
select is((select s from snap0), pg_temp.snapshot(), 'A-90 - none of those refusals wrote anything');

-- ── Row 33: the act ────────────────────────────────────────────────────────
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a1'), '  right@a.test  '),
  jsonb_build_object('store_id', pg_temp.s('a1'), 'store_account_email', 'right@a.test'),
  'A-159, O-01 d17 - an unlinked Store''s store account email corrected, trimmed: {store_id, store_account_email}');
select is((select array[store_account_email, coalesce(auth_user_id::text, 'null')] from public.stores where id = pg_temp.s('a1')),
  array['right@a.test', 'null'], 'A-159 - the Store holds the corrected email and is still unlinked: no Auth call was made');
select is((pg_temp.slog(pg_temp.s('a1')) -> 0) - 'at',
  jsonb_build_object('action', 'store_account_email_set', 'actor_user_id', pg_temp.sys('f1'), 'manager_user_id', null,
                     'request_id', '00000000-0000-0000-00bb-000000000001', 'terminal_id', null, 'principal', 'sysadmin',
                     'before', jsonb_build_object('store_account_email', 'wrong@a.test'),
                     'after', jsonb_build_object('store_account_email', 'right@a.test')),
  'A-159, O-01 d5, A-94 - stores.log: the email before and after, with the System Administrator''s auth_user_id, the request id and principal sysadmin');
select is((pg_temp.olog(pg_temp.o('a')) -> 0) - 'at',
  jsonb_build_object('action', 'store_account_email_set', 'actor_user_id', pg_temp.sys('f1'), 'manager_user_id', null,
                     'request_id', '00000000-0000-0000-00bb-000000000001', 'terminal_id', null, 'principal', 'sysadmin',
                     'before', jsonb_build_object('store_id', pg_temp.s('a1'), 'store_account_email', 'wrong@a.test'),
                     'after', jsonb_build_object('store_id', pg_temp.s('a1'), 'store_account_email', 'right@a.test')),
  'A-159, O-01 d16, S-01 d3 - organizations.log: the Store id, before and after, where its Owners read what was done from outside');
select is(array[jsonb_array_length(pg_temp.slog(pg_temp.s('a1'))), jsonb_array_length(pg_temp.olog(pg_temp.o('a')))], array[1, 1],
  'A-159 - one entry on each log');

-- A linked Store: refused linked; the row and both logs unchanged.
create temp table snap_linked as select pg_temp.snapshot() as s;
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a2'), 'new@a.test'), pg_temp.refusal('WX409', 'invalid_state', 'linked'),
  'A-159, A-128, O-01 d17 - a linked Store is refused WX409 / invalid_state / linked: once linked, the email is the store account''s');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), gen_random_uuid(), 'new@a.test'), pg_temp.refusal('WX404', 'not_found'),
  'A-159 - an unknown Store: WX404 not_found');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a3'), 'not-an-address'), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'A-159 - an email that is not an address: invalid_input / p_store_account_email (shape-checked as store_create checks it)');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), null, 'x@a.test'), pg_temp.refusal('22023', 'invalid_input', 'p_store_id'),
  'A-159 - no Store named: invalid_input / p_store_id (the fake''s refusal)');
select is((select s from snap_linked), pg_temp.snapshot(), 'A-159 - and the row and both logs are unchanged by each');

-- ── Row 34: O-01 d18 — an address held inside the Store's Organization ─────
create temp table snap_18 as select pg_temp.snapshot() as s;
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a3'), ' O@A.Test '), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18 - store_account_email_set refuses the Owner''s email, in other case and with spaces: invalid_input / p_store_account_email');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a3'), 'dd@a.test'), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18 - a deactivated person''s email: refused the same');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a3'), 'RIGHT@a.test'), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18 - another Store''s store account email (A1''s, just corrected): refused the same');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a2'), 'o@a.test'), pg_temp.refusal('22023', 'invalid_input', 'p_store_account_email'),
  'O-01 d18, A-159 as amended - a linked Store given a held address answers invalid_input, not invalid_state: the held-address check runs before the linked check');
select is((select s from snap_18), pg_temp.snapshot(), 'O-01 d18 - nothing written by any of the four');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a1'), 'Right@A.test'),
  jsonb_build_object('store_id', pg_temp.s('a1'), 'store_account_email', 'Right@A.test'),
  'O-01 d18 - the Store''s own address in other case is accepted: the Store being corrected is excepted');
select pg_temp.as_sysadmin(pg_temp.sys('f1'));
select is(pg_temp.set_(pg_temp.sys('f1'), pg_temp.s('a3'), 'shared@b.test') ->> 'store_account_email', 'shared@b.test',
  'O-01 d18, A-86 - an address held only by a person of another Organization is accepted: only the Store''s own Organization is checked');

-- ── O-01 d15: the Owner's reset then returns the corrected address and a null account ──
select pg_temp.as_('authenticated', 'person', pg_temp.sys('03'), pg_temp.o('a'), null, pg_temp.u('03'));
select is(pg_temp.run(format('select app.store_account_reset(p_actor_user_id => %L::uuid, p_actor_initials => null, p_request_id => %L::uuid,
                                p_terminal_id => null, p_manager_pin => null, p_store_id => %L::uuid)', pg_temp.u('03'), gen_random_uuid(), pg_temp.s('a3'))),
  jsonb_build_object('store_id', pg_temp.s('a3'), 'store_account_email', 'shared@b.test', 'auth_user_id', null),
  'O-01 d15, d17 - store_account_reset on the corrected Store returns the new email and a null auth_user_id: the Server Action creates the account there');

select * from finish();
rollback;
