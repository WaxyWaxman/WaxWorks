-- O-01 D M1 - the schema this order adds: the Store's two system-minted
-- identifiers on `stores`, and the five M1 settings tables. Rows 1, 2, 5, 11, 17,
-- 18, 19 and 28 of the order (their schema halves; the values store_create
-- writes are 0051's).
--   A-4, A-118 - no client writes any of the six; select only, under §5's shape.
--   A-86       - every new table carries org_id and store_id, keyed to stores (org_id, id).
--   A-142      - store_number: one global identity, generated always, in range;
--                position: unique within the Organization; the sequence's grants revoked.
--   A-90       - stores_identity carries both; sysadmin holds nothing on the five.
--   A-155, A-156 - the address columns, province checked; receipt_layout checked.
--   A-157      - the tender behaviors; one rounding tender per Store, always active.
--   A-158      - currencies.rate_ppm is an integer.
--   A-137      - waxworks_app holds no delete on the five.
begin;
select no_plan();

-- ── Fixture. Rows written by hand stand in for organization_create (S-01) and
--    for store_create, whose own tests are 0051's: this file holds the schema. ──
insert into public.organizations (id, name) values
  ('00000000-0000-0000-0000-00000000000a', 'Org A'),
  ('00000000-0000-0000-0000-00000000000b', 'Org B');
insert into public.stores (id, org_id, trading_name, position) values
  ('00000000-0000-0000-0001-0000000000a1', '00000000-0000-0000-0000-00000000000a', 'A One', 1),
  ('00000000-0000-0000-0001-0000000000b1', '00000000-0000-0000-0000-00000000000b', 'B One', 1);

create function pg_temp.five() returns text[] language sql immutable as $$
  select array['currencies', 'settings_log', 'store_settings', 'tax_groups', 'tender_types']
$$;

-- ── Row 1: A-4 — no client grant writes any of the six ─────────────────────
select is((select array_agg(t order by t) from unnest(pg_temp.five() || array['stores']) t
            where has_table_privilege('authenticated', 'public.' || t, 'insert')
               or has_table_privilege('authenticated', 'public.' || t, 'update')
               or has_table_privilege('authenticated', 'public.' || t, 'delete')),
  null, 'A-4 - authenticated holds no insert, update or delete on stores, store_settings, tender_types, currencies, tax_groups or settings_log');
select is((select count(*)::int from unnest(pg_temp.five()) t where to_regclass('public.' || t) is not null), 5,
  'A-53, A-112 - the five M1 settings tables exist: store_settings, tender_types, currencies, tax_groups, settings_log');

-- ── Row 2: A-86 — each carries org_id and store_id, keyed to stores (org_id, id) ──
select is((select array_agg(t order by t) from unnest(pg_temp.five()) t
            where not (exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t and c.column_name = 'org_id' and c.is_nullable = 'NO')
                   and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t and c.column_name = 'store_id' and c.is_nullable = 'NO'))),
  null, 'A-86 - each of the five carries org_id and store_id, both not null');
select is((select array_agg(t order by t) from unnest(pg_temp.five()) t
            where not exists (
              select 1 from pg_constraint k
               where k.conrelid = ('public.' || t)::regclass and k.contype = 'f' and k.confrelid = 'public.stores'::regclass
                 and (select array_agg(a.attname::text order by x.n) from unnest(k.conkey) with ordinality x(attnum, n)
                        join pg_attribute a on a.attrelid = k.conrelid and a.attnum = x.attnum) = array['org_id', 'store_id']
                 and (select array_agg(a.attname::text order by x.n) from unnest(k.confkey) with ordinality x(attnum, n)
                        join pg_attribute a on a.attrelid = k.confrelid and a.attnum = x.attnum) = array['org_id', 'id'])),
  null, 'A-86 - each of the five has a composite foreign key (org_id, store_id) to stores (org_id, id)');

-- ── Row 5: A-118 — revoked, select only, the Store-dimensioned shape ───────
select is((select array_agg(t || ':' || r order by t, r) from unnest(pg_temp.five()) t, unnest(array['anon', 'service_role']) r
            where exists (select 1 from information_schema.role_table_grants g
                           where g.table_schema = 'public' and g.table_name = t and g.grantee = r)),
  null, 'A-118 - none of the five grants anything to anon or service_role');
select is((select array_agg(t order by t) from unnest(pg_temp.five()) t
            where not has_table_privilege('authenticated', 'public.' || t, 'select')
               or exists (select 1 from information_schema.role_table_grants g
                           where g.table_schema = 'public' and g.table_name = t and g.grantee = 'authenticated' and g.privilege_type <> 'SELECT')),
  null, 'A-118 - authenticated holds select on each of the five and nothing else (the shell reads store_settings, A-50; settings_log is readable as its record is, A-95)');
select is((select array_agg(t order by t) from unnest(pg_temp.five()) t
            where not (select c.relrowsecurity from pg_class c where c.oid = ('public.' || t)::regclass)),
  null, 'A-86 - row-level security is on for each of the five');
select is((select array_agg(t order by t) from unnest(pg_temp.five()) t
            where (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = t) <> 1
               or not exists (select 1 from pg_policies p
                               where p.schemaname = 'public' and p.tablename = t and p.policyname = 'store_isolation' and p.cmd = 'SELECT'
                                 and p.qual ~ 'org_id = authz\.org_id\(\)' and p.qual ~ 'store_id = authz\.store_id\(\)'
                                 and p.qual ~ 'authz\.store_reachable\(\)')),
  null, 'A-118 - each of the five has exactly one policy, store_isolation, for select on (org_id, store_id, authz.store_reachable())');
-- The identity's sequence (A-142: its default grants revoked as A-118 does for tables).
select is(pg_get_serial_sequence('public.stores', 'store_number'), 'public.stores_store_number_seq',
  'A-142 - store_number is drawn from the identity sequence public.stores_store_number_seq');
select is((select array_agg(r order by r) from unnest(array['anon', 'authenticated', 'service_role', 'sysadmin']) r
            where has_sequence_privilege(r, 'public.stores_store_number_seq', 'usage')
               or has_sequence_privilege(r, 'public.stores_store_number_seq', 'select')
               or has_sequence_privilege(r, 'public.stores_store_number_seq', 'update')),
  null, 'A-142, A-118 - the sequence grants nothing to anon, authenticated, service_role or sysadmin');
select is((select array_agg(a.grantee::regrole::text || ':' || a.privilege_type order by 1)
             from pg_class c, aclexplode(c.relacl) a
            where c.oid = 'public.stores_store_number_seq'::regclass and a.grantee <> c.relowner),
  null, 'A-142 - (the sequence''s relacl names nobody but its owner)');

-- ── Row 11: A-142 — store_number and position, the schema half ─────────────
select is((select a.attidentity::text from pg_attribute a where a.attrelid = 'public.stores'::regclass and a.attname = 'store_number'), 'a',
  'A-142 - store_number is generated always as identity');
select is((select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.stores'::regclass and a.attname = 'store_number'), 'integer',
  'A-142 - store_number is an integer');
select is((select array[s.seqstart, s.seqmin, s.seqmax, s.seqincrement]::bigint[] from pg_sequence s where s.seqrelid = 'public.stores_store_number_seq'::regclass),
  array[1000001, 1000000, 9999999, 1]::bigint[], 'A-142 - one global sequence: start 1000001, min 1000000, max 9999999, by 1');
select ok(not (select s.seqcycle from pg_sequence s where s.seqrelid = 'public.stores_store_number_seq'::regclass),
  'A-142 - no cycle: past 9999999 it fails rather than repeat a Store ID');
select ok(exists (select 1 from pg_constraint k where k.conrelid = 'public.stores'::regclass and k.contype = 'u'
                   and k.conkey = array[(select attnum from pg_attribute where attrelid = 'public.stores'::regclass and attname = 'store_number')]),
  'A-142 - store_number is unique across every Organization');
select ok(exists (select 1 from pg_constraint k where k.conrelid = 'public.stores'::regclass and k.contype = 'c'
                   and pg_get_constraintdef(k.oid) ~ 'store_number >= 1000000' and pg_get_constraintdef(k.oid) ~ 'store_number <= 9999999'),
  'A-142 - check (store_number between 1000000 and 9999999)');
select is((select a.attnotnull from pg_attribute a where a.attrelid = 'public.stores'::regclass and a.attname = 'position'), true,
  'A-142 - position is not null');
select is((select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.stores'::regclass and a.attname = 'position'), 'integer',
  'A-142 - position is an integer');
select throws_ok($$insert into public.stores (org_id, trading_name, position, store_number)
                   values ('00000000-0000-0000-0000-00000000000a', 'Supplied', 2, 1234567)$$,
  '428C9', null, 'A-142 - an insert supplying store_number fails: generated always (M-06 d47 - editable by nobody)');
select throws_ok($$insert into public.stores (org_id, trading_name, position)
                   values ('00000000-0000-0000-0000-00000000000a', 'Twin', 1)$$,
  '23505', null, 'A-142 - two Stores of one Organization with one position fail unique (org_id, position)');
select lives_ok($$insert into public.stores (id, org_id, trading_name, position)
                  values ('00000000-0000-0000-0001-0000000000b2', '00000000-0000-0000-0000-00000000000b', 'B Two', 2)$$,
  'A-142 - position 2 in Organization B beside position 1 in A and B: positions are per Organization');
-- M1 seed (row 13): the seeded Store stands beside this fixture's; the fixture's
-- three are counted by their Organizations, and no two Stores of the table share one.
select ok((select count(distinct store_number) = 3 and min(store_number) >= 1000001 from public.stores
            where org_id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')),
  'A-142 - each Store written took its own store_number from the sequence');
select ok((select count(distinct store_number) = count(*) from public.stores),
  'A-142 - and none repeats a Store ID already taken, the seeded Store''s included');
-- A-142's verify-in-build (c): an update to DEFAULT re-mints a generated always identity.
create temp table remint as select store_number as before from public.stores where id = '00000000-0000-0000-0001-0000000000b2';
update public.stores set store_number = default where id = '00000000-0000-0000-0001-0000000000b2';
select ok((select s.store_number > r.before from public.stores s, remint r where s.id = '00000000-0000-0000-0001-0000000000b2'),
  'A-142 - (verify-in-build c) update ... set store_number = default re-mints it: the structural test in 0052 is the control that holds "editable by nobody"');
select throws_ok($$update public.stores set store_number = 1000000 where id = '00000000-0000-0000-0001-0000000000b2'$$,
  '428C9', null, 'A-142 - an update naming a value is refused: generated always');

-- ── Row 28: A-90 — stores_identity gains both; sysadmin holds nothing on the five ──
select is((select array_agg(column_name::text order by column_name::text) from information_schema.columns
            where table_schema = 'public' and table_name = 'stores_identity'),
  array['active', 'id', 'org_id', 'position', 'store_account_email', 'store_number', 'trading_name'],
  'A-90, A-142 - stores_identity lists exactly active, id, org_id, position, store_account_email, store_number, trading_name');
select ok(not has_table_privilege('sysadmin', 'public.stores', 'select'), 'A-90 - still no grant on stores itself to sysadmin');
select is((select array_agg(t || ':' || priv order by t, priv) from unnest(pg_temp.five()) t,
                  unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) priv
            where has_table_privilege('sysadmin', 'public.' || t, priv)),
  null, 'A-90 - sysadmin has no privilege on store_settings, tender_types, currencies, tax_groups or settings_log');

-- ── Row 17: store_settings' columns (§5, M-06 d14, d25, d34, d40, d41, d44, d46, d50, d64; A-49, A-50, A-56, A-155, A-156) ──
select has_column('public', 'store_settings', c, 'M-06 - store_settings carries ' || c)
  from unnest(array['home_currency_id', 'default_tax_group_id', 'session_lapse_seconds', 'price_ending_minor',
                    'dead_stock_days', 'stream_aging_days', 'receipt_width', 'drawer_policy', 'fiscal_year_end',
                    'legal_name', 'website', 'logo_path']) c;
select has_column('public', 'store_settings', c, 'A-155 - the address column ' || c)
  from unnest(array['address_line1', 'address_line2', 'city', 'province', 'postal_code']) c;
select has_column('public', 'store_settings', c, 'A-156, M-06 d74 - the text column ' || c)
  from unnest(array['phone', 'email', 'refund_policy', 'note_1', 'note_2']) c;
select has_column('public', 'store_settings', c, 'A-156, M-06 d78 - the social column ' || c)
  from unnest(array['discogs', 'instagram', 'facebook', 'tiktok', 'bandcamp']) c;
select has_column('public', 'store_settings', 'receipt_layout', 'A-156 - store_settings carries receipt_layout');
select is((select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.store_settings'::regclass and a.attname = 'receipt_layout'),
  'jsonb', 'A-156 - receipt_layout is jsonb');
select is((select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.store_settings'::regclass and a.attname = 'price_ending_minor'),
  'bigint', 'A-49, A-15 - the price ending is an integer of minor units');
select is((select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
            where d.adrelid = 'public.store_settings'::regclass and a.attname = 'session_lapse_seconds'),
  '300', 'A-50 - store_settings.session_lapse_seconds, default 300');
select is((select array_agg(a.attname::text order by a.attname) from pg_attribute a
            where a.attrelid = 'public.store_settings'::regclass and a.attnum > 0 and not a.attisdropped
              and a.attname ~* '(registration|gst|tax_number|business_number|bn)'),
  null, 'M-06 d48, d75 - no column on store_settings holds a tax registration number: it is the tax type''s, with M2');
select is((select array_agg(a.attname::text order by a.attname) from pg_attribute a
            where a.attrelid = 'public.store_settings'::regclass and a.attnum > 0 and not a.attisdropped
              and a.attname in ('store_number', 'position')),
  null, 'A-142, M-06 d47 - store_settings shows the two identifiers held on stores and does not hold them');

-- A row to test the checks against: the fixture's Store A1, its currency and group.
insert into public.currencies (id, org_id, store_id, code, rate_ppm, rate_set_on) values
  ('00000000-0000-0000-0004-0000000000c1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'CAD', 1000000, '2026-11-28');
insert into public.tax_groups (id, org_id, store_id, name, short_name) values
  ('00000000-0000-0000-0004-0000000000d1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'Alberta', 'AB');
create function pg_temp.layout(p_header text[], p_footer text[]) returns jsonb language sql immutable as $$
  select jsonb_build_object('header', coalesce((select jsonb_agg(jsonb_build_object('element', e, 'on', true) order by n) from unnest(p_header) with ordinality x(e, n)), '[]'),
                            'footer', coalesce((select jsonb_agg(jsonb_build_object('element', e, 'on', false) order by n) from unnest(p_footer) with ordinality x(e, n)), '[]'))
$$;
create function pg_temp.settings_row(p_province text, p_layout jsonb) returns text language sql as $$
  select format($f$insert into public.store_settings (org_id, store_id, home_currency_id, default_tax_group_id, price_ending_minor,
                     dead_stock_days, stream_aging_days, receipt_width, drawer_policy, fiscal_year_end, province, receipt_layout)
                   values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', '00000000-0000-0000-0004-0000000000c1',
                           '00000000-0000-0000-0004-0000000000d1', 99, 180, 14, '80mm', 'every_sale', '03-31', %L, %L::jsonb)$f$, p_province, p_layout)
$$;
create function pg_temp.d77() returns jsonb language sql immutable as $$
  select pg_temp.layout(array['logo', 'trading_name', 'address', 'phone', 'email', 'website'],
                        array['refund_policy', 'note_1', 'note_2', 'discogs', 'instagram', 'facebook', 'tiktok', 'bandcamp'])
$$;

-- A-155: province is a nullable two-letter code, one of Canada's thirteen.
select throws_ok(pg_temp.settings_row('XX', pg_temp.d77()), '23514', null,
  'A-155 - province refuses a code outside Canada''s thirteen provinces and territories');
select throws_ok(pg_temp.settings_row('ab', pg_temp.d77()), '23514', null,
  'A-155 - (and refuses the code in lower case: the two-letter code as Canada Post writes it)');
-- A-156: the layout holds each of the fourteen elements exactly once across the two lists.
select throws_ok(pg_temp.settings_row('AB', pg_temp.layout(array['logo', 'trading_name', 'address', 'phone', 'email'],
                   array['refund_policy', 'note_1', 'note_2', 'discogs', 'instagram', 'facebook', 'tiktok', 'bandcamp'])), '23514', null,
  'A-156 - receipt_layout refuses a layout missing an element (website)');
select throws_ok(pg_temp.settings_row('AB', pg_temp.layout(array['logo', 'trading_name', 'address', 'phone', 'email', 'website', 'logo'],
                   array['refund_policy', 'note_1', 'note_2', 'discogs', 'instagram', 'facebook', 'tiktok', 'bandcamp'])), '23514', null,
  'A-156 - receipt_layout refuses a layout duplicating an element (logo twice)');
select throws_ok(pg_temp.settings_row('AB', pg_temp.layout(array['logo', 'trading_name', 'address', 'phone', 'email', 'website'],
                   array['refund_policy', 'note_1', 'note_2', 'discogs', 'instagram', 'facebook', 'tiktok', 'myspace'])), '23514', null,
  'A-156 - receipt_layout refuses a layout naming an unknown element (myspace in place of bandcamp)');
select throws_ok(pg_temp.settings_row('AB', pg_temp.layout(array['logo', 'trading_name', 'address', 'phone', 'email', 'website'],
                   array['refund_policy', 'note_1', 'note_2', 'discogs', 'instagram', 'facebook', 'tiktok', 'bandcamp', 'myspace'])), '23514', null,
  'A-156 - receipt_layout refuses a fifteenth, unknown element beside the fourteen');
select throws_ok(pg_temp.settings_row('AB', jsonb_set(pg_temp.d77(), '{header,0,on}', '"yes"')), '23514', null,
  'A-156 - receipt_layout refuses an element whose on is not a boolean (its one on/off)');
select throws_ok(pg_temp.settings_row('AB', jsonb_build_object('header', pg_temp.d77() -> 'header', 'footer', pg_temp.d77() -> 'footer', 'middle', '[]'::jsonb)), '23514', null,
  'A-156 - receipt_layout refuses a region beside header and footer');
-- O-01 D M1 finding 1: lax jsonpath unwraps an array-valued element, so one entry
-- naming all fourteen satisfied every presence test beside thirteen unknown names.
select throws_ok(pg_temp.settings_row('AB', jsonb_build_object(
                   'header', jsonb_build_array(jsonb_build_object('element',
                               (select jsonb_agg(e -> 'element') from jsonb_array_elements((pg_temp.d77() -> 'header') || (pg_temp.d77() -> 'footer')) e), 'on', true)),
                   'footer', (select jsonb_agg(jsonb_build_object('element', 'x' || n, 'on', false) order by n) from generate_series(1, 13) n))), '23514', null,
  'A-156 - receipt_layout refuses an entry whose element is an array of all fourteen names beside unknown ones (finding 1: lax-mode unwrapping)');
select throws_ok(pg_temp.settings_row('AB', jsonb_set(pg_temp.d77(), '{footer,7,element}', '{"name": "bandcamp"}')), '23514', null,
  'A-156 - receipt_layout refuses an element that is an object, not a string');
select throws_ok(pg_temp.settings_row('AB', jsonb_set(pg_temp.d77(), '{footer,7}', '["bandcamp"]')), '23514', null,
  'A-156 - receipt_layout refuses an entry that is an array, not an object');
select throws_ok(pg_temp.settings_row('AB', jsonb_set(pg_temp.d77(), '{footer,7}', '{"on": false}')), '23514', null,
  'A-156 - receipt_layout refuses an entry with no element');
-- O-01 D M1 finding 16 (finding 1 reopened): an entry that is an ARRAY OF OBJECTS.
-- A lax filter unwraps it and tests the objects inside, while jsonb_array_length
-- counts it once. The re-review's three shapes, each refused:
select throws_ok(pg_temp.settings_row('AB', jsonb_build_object(
                   'header', jsonb_build_array((pg_temp.d77() -> 'header') || (pg_temp.d77() -> 'footer')),
                   'footer', (select jsonb_agg(jsonb_build_object('element', 'bogus', 'on', false)) from generate_series(1, 13) n))), '23514', null,
  'A-156 - receipt_layout refuses one entry holding all fourteen element objects beside thirteen bogus entries (finding 16)');
select throws_ok(pg_temp.settings_row('AB', jsonb_build_object(
                   'header', jsonb_build_array(
                               (select jsonb_agg(e order by n) from jsonb_array_elements((pg_temp.d77() -> 'header') || (pg_temp.d77() -> 'footer')) with ordinality x(e, n) where n <= 7),
                               (select jsonb_agg(e order by n) from jsonb_array_elements((pg_temp.d77() -> 'header') || (pg_temp.d77() -> 'footer')) with ordinality x(e, n) where n > 7)),
                   'footer', (select jsonb_agg(jsonb_build_object('element', 'bogus', 'on', false)) from generate_series(1, 12) n))), '23514', null,
  'A-156 - receipt_layout refuses two entries of seven element objects each beside twelve bogus entries (finding 16)');
select throws_ok(pg_temp.settings_row('AB', jsonb_set(pg_temp.d77(), '{footer,7}', '[{"element": "bandcamp", "on": false}]')), '23514', null,
  'A-156 - receipt_layout refuses [{"element": "bandcamp", "on": false}] in place of bandcamp''s entry (finding 16)');
select lives_ok(pg_temp.settings_row(null, pg_temp.d77()),
  'A-155, A-156 - a null province and d77''s arrangement are accepted');
select throws_ok($$update public.store_settings set fiscal_year_end = '13-01' where store_id = '00000000-0000-0000-0001-0000000000a1'$$, '23514', null,
  'M-06 d64 - fiscal_year_end is a month and day, MM-DD (the contract''s form): 13-01 is refused');
-- O-01 D M1 row 36, A-163: a real day of a non-leap year; anything else is refused by the check.
select lives_ok(format($$update public.store_settings set fiscal_year_end = %L where store_id = '00000000-0000-0000-0001-0000000000a1'$$, d),
  'A-163 - fiscal_year_end ' || d || ' is accepted: a real day of a non-leap year')
  from unnest(array['03-31', '12-31', '02-28', '01-01']) d;
select throws_ok(format($$update public.store_settings set fiscal_year_end = %L where store_id = '00000000-0000-0000-0001-0000000000a1'$$, d), '23514', null,
  'A-163 - fiscal_year_end ' || d || ' is refused by the check')
  from unnest(array['02-29', '02-30', '04-31', '13-01', '00-10', '3-31', '03-00', '03-31 ']) d;
select throws_ok($$update public.store_settings set receipt_width = '72mm' where store_id = '00000000-0000-0000-0001-0000000000a1'$$, '23514', null,
  'M-06 d50 - receipt_width is one of 80mm, 58mm, letter');
select throws_ok($$update public.store_settings set drawer_policy = 'sometimes' where store_id = '00000000-0000-0000-0001-0000000000a1'$$, '23514', null,
  'M-06 d25 - drawer_policy is one of three positions: every Sale, cash tenders only, never');
select throws_ok($$insert into public.store_settings (org_id, store_id, home_currency_id, default_tax_group_id, price_ending_minor,
                     dead_stock_days, stream_aging_days, receipt_width, drawer_policy, fiscal_year_end, receipt_layout)
                   select org_id, store_id, home_currency_id, default_tax_group_id, price_ending_minor, dead_stock_days, stream_aging_days,
                          receipt_width, drawer_policy, fiscal_year_end, receipt_layout from public.store_settings$$, '23505', null,
  'A-50, A-112 - one store_settings row per Store');

-- ── Row 18: tender_types (M-06 d22, d23, d26; §5; A-157) ───────────────────
select is((select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e where e.enumtypid = 'public.tender_behavior'::regtype),
  array['cash', 'card', 'store_credit', 'gift_card', 'payout', 'used_credit', 'rounding'],
  'M-06 d4, §5 - the behavior enum holds exactly cash, card, store_credit, gift_card, payout, used_credit, rounding');
select is((select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.tender_types'::regclass and a.attname = 'behavior'),
  'tender_behavior', 'M-06 d4 - tender_types.behavior is that enum: behavior is code, the name is data');
select hasnt_column('public', 'tender_types', 'code', 'A-64, M-06 d58 - tender_types has no code column: retired');
select hasnt_column('public', 'tender_types', 'selectable', 'A-157 - and no selectable column: never selectable is a rule of the behavior');
select has_column('public', 'tender_types', 'active', 'M-06 d23 - each tender is individually toggleable (active)');
insert into public.tender_types (org_id, store_id, name, behavior) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'Cash rounding', 'rounding'),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'Visa', 'card'),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'Amex', 'card');
select pass('M-06 d22 - many tenders share one behavior: Visa and Amex are two card rows');
select throws_ok($$insert into public.tender_types (org_id, store_id, name, behavior)
                   values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'Second rounding', 'rounding')$$,
  '23505', null, 'A-157 - a second rounding tender at one Store is refused by the partial unique index');
select lives_ok($$insert into public.tender_types (org_id, store_id, name, behavior)
                  values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0001-0000000000b1', 'Cash rounding', 'rounding')$$,
  'A-157 - (one per Store: another Store has its own)');
select throws_ok($$update public.tender_types set active = false where behavior = 'rounding' and store_id = '00000000-0000-0000-0001-0000000000a1'$$,
  '23514', null, 'A-157 - setting the rounding tender inactive is refused by the check: M-06 d26''s system-owned row cannot be switched off');
select lives_ok($$update public.tender_types set active = false where name = 'Amex' and store_id = '00000000-0000-0000-0001-0000000000a1'$$,
  'M-06 d23 - any other tender may be switched off');

-- ── Row 19: currencies and tax_groups (M-06 d9, d14, d33, d34, d59, d61; A-158) ──
select is((select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.currencies'::regclass and a.attname = 'rate_ppm'),
  'bigint', 'A-158 - currencies.rate_ppm is a bigint: an integer of parts per million, home per foreign unit');
select is((select format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = 'public.currencies'::regclass and a.attname = 'rate_set_on'),
  'date', 'M-06 d33, E-02 d58 - each rate carries the calendar day it was last set');
select has_column('public', t, 'active', 'M-06 d9 - ' || t || ' carries active: deactivated, never deleted')
  from unnest(array['currencies', 'tax_groups', 'tender_types']) t;
select has_column('public', 'tax_groups', 'short_name', 'M-06 d14 - a tax group carries a ShortName');
select throws_ok($$insert into public.currencies (org_id, store_id, code, rate_ppm, rate_set_on)
                   values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0001-0000000000a1', 'CAD', 1000000, '2026-11-28')$$,
  '23505', null, 'M-06 d33 - one current rate per currency: a second CAD row at one Store is refused');
select throws_ok($$update public.store_settings set default_tax_group_id = '00000000-0000-0000-0004-0000000000d9'$$,
  '23503', null, 'M-06 d14 - store_settings.default_tax_group_id references a tax group of its Store');
select throws_ok($$update public.store_settings set home_currency_id = '00000000-0000-0000-0004-0000000000c9'$$,
  '23503', null, 'M-06 d34 - store_settings.home_currency_id references a currency of its Store');
select is((select array_agg(t order by t) from unnest(pg_temp.five()) t where has_table_privilege('waxworks_app', 'public.' || t, 'delete')),
  null, 'A-137, M-06 d9 - waxworks_app holds no delete on any of the five: referenced settings are deactivated, never deleted');
select is((select array_agg(t || ':' || priv order by t, priv) from unnest(pg_temp.five()) t, unnest(array['select', 'insert', 'update']) priv
            where not has_table_privilege('waxworks_app', 'public.' || t, priv)),
  null, 'A-104 - waxworks_app holds select, insert and update on each of the five (the ceiling)');

-- ── Row 6: A-94 — the settings rows and settings_log carry the correlation columns ──
select is((select array_agg(t || '.' || c order by t, c) from unnest(pg_temp.five()) t, unnest(array['request_id', 'terminal_id', 'principal']) c
            where not exists (select 1 from information_schema.columns x where x.table_schema = 'public' and x.table_name = t and x.column_name = c)),
  null, 'A-94, §5 - each of the five carries request_id, terminal_id and principal (every artifact row and every log row)');
select has_column('public', 'settings_log', c, 'A-52 - settings_log carries ' || c)
  from unnest(array['actor_user_id', 'manager_user_id', 'at', 'key', 'before', 'after']) c;

select * from finish();
rollback;
