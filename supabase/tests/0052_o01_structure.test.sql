-- O-01 D M1 - structural assertions over store_create, store_account_reset and
-- store_account_email_set, read from their own source (comments stripped), in
-- 0033's and 0042's shape: an order a runtime test in one session cannot see
-- fails here. Rows 3, 11, 12, 13, 15, 22, 26, 33 and 34 of the order.
--   A-103, A-113 - the two O functions call app_internal.header once and restate none of it.
--   A-142  - no function writes store_number.
--   A-138, A-142, A-144 - store_create: the Organization's row, then the position;
--            store_account_reset: the Store's row; store_account_email_set: the
--            Organization's row, then the Store's, FOR UPDATE.
--   A-140, A-141 - the authoriser re-checked after the last lock and the act's own refusals, before the first write.
--   A-52   - only store_create writes settings_log at M1.
--   O-01 d6, A-159 - store_account_email is written by store_create and the S correction alone; auth_user_id by auth_user_link alone.
--   O-01 d18 - the held-address check: after the Organization's lock, before the position (store_create);
--              before the linked refusal (store_account_email_set).
begin;
select no_plan();

create function pg_temp.src(p_name text) returns text language sql stable as $$
  select regexp_replace(p.prosrc, '--[^\n]*', '', 'g')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = p_name
$$;
create function pg_temp.at(p_name text, p_phrase text) returns int language sql stable as $$
  select position(p_phrase in pg_temp.src(p_name))
$$;
create function pg_temp.last_at(p_name text, p_phrase text) returns int language sql stable as $$
  select case when position(p_phrase in pg_temp.src(p_name)) = 0 then 0
              else length(pg_temp.src(p_name)) - position(reverse(p_phrase) in reverse(pg_temp.src(p_name))) - length(p_phrase) + 2 end
$$;
create function pg_temp.times(p_name text, p_phrase text) returns int language sql stable as $$
  select (length(pg_temp.src(p_name)) - length(replace(pg_temp.src(p_name), p_phrase, ''))) / length(p_phrase)
$$;
create function pg_temp.first_write(p_name text) returns int language sql stable as $$
  select min(x) from (select nullif(pg_temp.at(p_name, w), 0) x
                        from unnest(array['insert into public.', 'update public.', 'delete from public.']) w) y
$$;
create function pg_temp.two() returns text[] language sql immutable as $$
  select array['store_create', 'store_account_reset']
$$;
-- Every function body in app and app_internal, comments stripped.
create function pg_temp.bodies() returns table (fn text, body text) language sql stable as $$
  select n.nspname || '.' || p.proname, regexp_replace(p.prosrc, '--[^\n]*', '', 'g')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('app', 'app_internal')
$$;

select is((select count(*)::int from unnest(pg_temp.two() || array['store_account_email_set']) f where pg_temp.src(f) is not null), 3,
  'A-113 - store_create, store_account_reset and store_account_email_set exist in app');

-- ── Row 3: A-103, A-113 — the header, held once ────────────────────────────
select is((select array_agg(f order by f) from unnest(pg_temp.two()) f
            where pg_temp.times(f, 'app_internal.header(') <> 1
               or pg_temp.src(f) !~* 'v_h\s*:=\s*app_internal\.header\(p_actor_user_id,\s*p_actor_initials,\s*p_request_id,\s*p_terminal_id,\s*p_manager_pin\);\s*if\s+v_h\s*\?\s*''code''\s+then\s+return\s+v_h;\s*end\s+if;'),
  null, 'A-103 - each calls app_internal.header exactly once, with the M / O header''s arguments, and returns a refusal it gives at once (A-119; 0033''s shape)');
select is((select array_agg(f order by f) from unnest(pg_temp.two()) f
            where pg_temp.at(f, 'actor_mismatch') > 0 or pg_temp.at(f, 'terminal_mismatch') > 0
               or pg_temp.at(f, 'transaction_read_only') > 0 or pg_temp.at(f, 'pin_resolve') > 0
               or pg_temp.at(f, 'authz.user_id()') > 0 or pg_temp.at(f, 'public.terminals') > 0),
  null, 'A-103 - neither restates the actor or terminal check, the read-only guard or the PIN resolution');
select is((select array_agg(f order by f) from unnest(pg_temp.two()) f
            where not (pg_temp.at(f, 'no_tenant') > 0 and pg_temp.at(f, 'no_tenant') < pg_temp.at(f, 'app_internal.header('))),
  null, 'A-103 - each asserts its tenant before the header, as the ten do');
select is((select array_agg(f order by f) from unnest(pg_temp.two()) f
            where not (pg_temp.src(f) ~* 'if\s+v_by_role\s*<>\s*''owner''\s+then\s+raise\s+exception\s+''role_refused''\s+using\s+errcode\s*=\s*''42501'',\s*detail\s*=\s*''owner'''
                   and pg_temp.at(f, 'detail = ''owner''') > pg_temp.at(f, 'app_internal.header(')
                   and pg_temp.at(f, 'detail = ''owner''') < pg_temp.at(f, 'for no key update'))),
  null, 'O-01 d1, §6 - each, after the header, asks whether the authoriser is an Owner and refuses role_refused / owner, before its body');

-- ── Row 11: A-142 — nothing writes store_number ────────────────────────────
select is((select array_agg(fn order by fn) from pg_temp.bodies()
            where body ~* 'update\s+public\.stores\M[^;]*\mstore_number\s*='
               or body ~* 'insert\s+into\s+public\.stores\s*\([^)]*\mstore_number\M'),
  null, 'A-142 - no function in app or app_internal updates or inserts store_number: an update to DEFAULT would re-mint it (0050''s verify-in-build c), so this is the control');
select is((select array_agg(fn order by fn) from pg_temp.bodies()
            where body ~* 'update\s+public\.stores\M[^;]*\mposition\s*='),
  null, 'A-142, M-06 d70 - nor updates position: neither is ever editable');

-- ── Row 12: A-138, A-142, A-144 — the locks ────────────────────────────────
select ok(pg_temp.src('store_create') ~* 'from\s+public\.organizations\s+o\s+where\s+o\.id\s*=\s*v_org_id\s+for\s+no\s+key\s+update'
      and pg_temp.times('store_create', 'for no key update') = 1
      and pg_temp.src('store_create') !~* 'for\s+(update|share|key\s+share)',
  'A-142, A-138 step 1a - store_create takes the Organization''s row FOR NO KEY UPDATE, once, and no other row lock');
select ok(pg_temp.at('store_create', 'for no key update') < pg_temp.at('store_create', 'max(s.position)')
      and pg_temp.at('store_create', 'for no key update') < pg_temp.at('store_create', 'insert into public.stores'),
  'A-142 - in store_create the Organization''s lock precedes max(position) and the insert: two Owners creating at once serialise');
select ok(pg_temp.at('store_create', 'for no key update') < pg_temp.first_write('store_create'),
  'A-144 - and precedes every write, the organizations.log append included');
select ok(pg_temp.src('store_account_reset') ~* 'from\s+public\.stores\s+s\s+where\s+s\.id\s*=\s*p_store_id\s+and\s+s\.org_id\s*=\s*v_org_id\s+for\s+no\s+key\s+update'
      and pg_temp.times('store_account_reset', 'for no key update') = 1
      and pg_temp.at('store_account_reset', 'public.organizations') = 0,
  'A-138 step 4 - store_account_reset looks the Store up by (id, org_id) under its row lock FOR NO KEY UPDATE, once; it takes no Organization lock (it appends no organizations.log)');
select ok(pg_temp.at('store_account_reset', 'for no key update') < pg_temp.at('store_account_reset', 'app_internal.authoriser_recheck(')
      and pg_temp.at('store_account_reset', 'app_internal.authoriser_recheck(') < pg_temp.at('store_account_reset', 'update public.stores'),
  'A-138, A-140 - in store_account_reset the Store-row lock precedes the re-check, which precedes the append');
select ok(pg_temp.src('store_account_email_set') ~* 'from\s+public\.organizations\s+o\s+where\s+o\.id\s*=\s*v_org_id\s+for\s+no\s+key\s+update'
      and pg_temp.src('store_account_email_set') ~* 'from\s+public\.stores\s+s\s+where\s+s\.id\s*=\s*p_store_id\s+for\s+update'
      and pg_temp.at('store_account_email_set', 'for no key update') < pg_temp.at('store_account_email_set', 'for update')
      and pg_temp.times('store_account_email_set', 'for no key update') = 1 and pg_temp.times('store_account_email_set', ' for update') = 1,
  'A-159, A-144 - store_account_email_set locks the Organization''s row (it appends organizations.log), then the Store''s row FOR UPDATE: A-138''s order, 1a then 4');

-- ── Row 13: A-140, A-141 — the re-check after the last lock, before the first write ──
select is((select array_agg(f order by f) from unnest(pg_temp.two()) f
            where pg_temp.times(f, 'app_internal.authoriser_recheck(') <> 1
               or pg_temp.at(f, 'app_internal.authoriser_recheck(') < pg_temp.last_at(f, 'for no key update')
               or pg_temp.at(f, 'app_internal.authoriser_recheck(') > pg_temp.first_write(f)),
  null, 'A-140 - in each of the two the authoriser is re-checked once, after its last lock and before its first write');
select is((select array_agg(f order by f) from unnest(pg_temp.two()) f
            where pg_temp.src(f) !~* 'app_internal\.authoriser_recheck\(v_org_id,\s*v_by_id,\s*''owner'''),
  null, 'A-140 - each re-checks the authoriser its header resolved (v_by_id), in its Organization, as an Owner');
select ok(pg_temp.at('store_account_reset', '''not_found''') > 0
      and pg_temp.at('store_account_reset', '''not_found''') < pg_temp.at('store_account_reset', 'app_internal.authoriser_recheck('),
  'A-141 - in store_account_reset the not_found lookup precedes the re-check: the act''s own lookups first');
select ok(pg_temp.at('store_create', 'app_internal.authoriser_recheck(') < pg_temp.at('store_create', 'max(s.position)'),
  'A-142 - in store_create the position is read after the re-check: lock, re-check, then max + 1');
select ok(pg_temp.last_at('store_account_email_set', 'public.system_administrators') > pg_temp.last_at('store_account_email_set', 'for update')
      and pg_temp.last_at('store_account_email_set', 'public.system_administrators') > pg_temp.last_at('store_account_email_set', '''linked''')
      and pg_temp.last_at('store_account_email_set', 'public.system_administrators') > pg_temp.last_at('store_account_email_set', '''not_found''')
      and pg_temp.last_at('store_account_email_set', 'public.system_administrators') > pg_temp.last_at('store_account_email_set', '''p_store_account_email''')
      and pg_temp.last_at('store_account_email_set', 'public.system_administrators') < pg_temp.first_write('store_account_email_set')
      and pg_temp.times('store_account_email_set', 'public.system_administrators') = 2,
  'A-140, A-141 - store_account_email_set re-reads the System Administrator after its last lock and its own refusals (not_found, invalid_input, linked), before its first write');

-- ── Row 34: O-01 d18 — where the held-address check sits ───────────────────
select ok(pg_temp.at('store_create', 'pg_catalog.lower(') > pg_temp.at('store_create', 'for no key update')
      and pg_temp.at('store_create', 'pg_catalog.lower(') < pg_temp.at('store_create', 'app_internal.authoriser_recheck(')
      and pg_temp.at('store_create', 'pg_catalog.lower(') < pg_temp.at('store_create', 'max(s.position)')
      and pg_temp.last_at('store_create', '''p_store_account_email''') < pg_temp.first_write('store_create'),
  'O-01 d18 - store_create''s held-address check runs after the Organization''s row is locked and before the position is minted and anything is written (re-approval 2026-11-25)');
select ok(pg_temp.src('store_create') ~* 'from\s+public\.users\s+u\s+where\s+u\.org_id\s*=\s*v_org_id\s+and\s+pg_catalog\.lower\(pg_catalog\.btrim\(u\.email'
      and pg_temp.src('store_create') ~* 'from\s+public\.stores\s+s\s+where\s+s\.org_id\s*=\s*v_org_id\s+and\s+pg_catalog\.lower\(pg_catalog\.btrim\(s\.store_account_email',
  'O-01 d18, A-86 - it reads the Organization''s own people (active or not) and Stores, trimmed and lower-cased on the stored side as on the given one');
select ok(pg_temp.at('store_account_email_set', 'pg_catalog.lower(') > pg_temp.at('store_account_email_set', 'for update')
      and pg_temp.at('store_account_email_set', 'pg_catalog.lower(') < pg_temp.at('store_account_email_set', '''linked''')
      and pg_temp.src('store_account_email_set') ~* 's\.id\s*<>\s*p_store_id',
  'O-01 d18, A-159 - store_account_email_set''s held-address check follows the Store''s lookup, precedes the linked refusal, and excepts the Store itself');

-- ── Row 15: A-52 — nothing else writes settings_log at M1 ──────────────────
select is((select array_agg(fn order by fn) from pg_temp.bodies() where body ~* 'public\.settings_log'),
  array['app.store_create'], 'A-52, A-112 - store_create is the only function that writes settings_log at M1');

-- ── Row 22: O-01 d6, A-159 — who writes the store account's email and Auth user ──
select is((select array_agg(fn order by fn) from pg_temp.bodies()
            where body ~* 'insert\s+into\s+public\.stores\s*\([^)]*\mstore_account_email\M'
               or body ~* 'update\s+public\.stores\M[^;]*\mstore_account_email\s*='),
  array['app.store_account_email_set', 'app.store_create'],
  'O-01 d6, A-159 - store_account_email is written by store_create and, for a Store with no account, by store_account_email_set: nothing else (not store_account_reset, O-01 d15)');
select is((select array_agg(fn order by fn) from pg_temp.bodies()
            where body ~* 'update\s+public\.stores\M[^;]*\mauth_user_id\s*='
               or body ~* 'insert\s+into\s+public\.stores\s*\([^)]*\mauth_user_id\M'),
  array['app.auth_user_link'], 'A-114, A-91 - stores.auth_user_id is written by auth_user_link alone');

-- ── Row 33: A-113 — store_account_email_set's S header, in 0042's shape ────
select ok(pg_temp.at('store_account_email_set', 'authz.principal()') > 0
      and pg_temp.at('store_account_email_set', 'authz.principal()') < pg_temp.at('store_account_email_set', 'actor_mismatch')
      and pg_temp.at('store_account_email_set', 'actor_mismatch') < pg_temp.at('store_account_email_set', 'public.system_administrators'),
  'A-113 - store_account_email_set asserts the principal, then the actor against the JWT subject, then the active system_administrators row');
select ok(pg_temp.at('store_account_email_set', 'public.system_administrators') < least(
            pg_temp.at('store_account_email_set', 'public.stores'), pg_temp.at('store_account_email_set', 'invalid_input')),
  'A-113 - the header comes before the body reads any Store or checks any argument');
select ok(pg_temp.src('store_account_email_set') !~* '(no_tenant|authz\.org_id\(\)|app_internal\.header\(|response\.status|transaction_read_only)',
  'A-113, A-119, A-129 - it asserts no tenant, calls no app_internal.header, returns no refusal and has no read-only guard: an S function');
select ok(pg_temp.src('store_account_email_set') !~* '\mauth\.',
  'A-159, A-91 - it touches nothing in schema auth: no Auth call');
select ok(pg_temp.src('store_account_email_set') ~* 'update\s+public\.stores\s+s\s+set\s+store_account_email\s*=\s*v_email,\s*log\s*=',
  'A-159 - it writes store_account_email (and the log) and no other column of the Store');

-- ── Row 35: A-162 — no server-zone day ────────────────────────────────────
select is((select array_agg(f order by f) from unnest(pg_temp.two() || array['store_account_email_set']) f
            where pg_temp.src(f) ~* '\mcurrent_date\M|\mlocaltimestamp\M'),
  null, 'A-162 - none of the three derives a day with current_date (the server''s zone)');
select ok(pg_temp.times('store_create', 'app_internal.store_day(pg_catalog.now())') = 2,
  'A-162 - store_create stamps both currency rows with app_internal.store_day(pg_catalog.now())');
select ok((select regexp_replace(p.prosrc, '--[^\n]*', '', 'g') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app_internal' and p.proname = 'store_day') ~* 'at\s+time\s+zone\s+''America/Edmonton''\s*\)\s*::\s*date',
  'A-162 - app_internal.store_day is (p_at at time zone ''America/Edmonton'')::date');

select * from finish();
rollback;
