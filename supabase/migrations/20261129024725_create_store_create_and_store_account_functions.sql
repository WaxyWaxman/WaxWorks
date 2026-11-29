set role waxworks_app;   -- A-104: the whole migration runs as the owner; functions only in this file

-- O-01 D M1 — the function half of store_create (the tables are 20261129023416's,
-- A-104). Three definer functions in app (§6 Identity):
--
--   store_create             — O (O-01 d1, d2; A-142, A-112, A-52; O-01 d5, d16, d18;
--                              E-01 d36, d43). Mints the Store, its first shop's
--                              settings, both log entries; the store account is
--                              the Server Action's (A-87, A-91), linked afterwards
--                              by auth_user_link (A-114).
--   store_account_reset      — O (O-01 d3, d15). The D half of a password reset:
--                              authorises, logs, returns what the Server Action needs.
--   store_account_email_set  — S (A-159, O-01 d17, d18). A System Administrator
--                              corrects the store account email of an unlinked Store.
--
-- The two O functions call app_internal.header (A-103, held once) and re-check the
-- authoriser after their last lock (A-140, A-141). Lock order (A-138, A-144):
-- store_create takes the Organization's row (step 1a) — it appends
-- organizations.log and reads max(position) under it (A-142); store_account_reset
-- takes the Store's row (step 4) and no Organization lock (it appends no
-- organizations.log); store_account_email_set takes the Organization's row, then
-- the Store's FOR UPDATE (A-159; A-144 for the organizations.log append).

-- ════════════════════════════════════════════════════════════════════════════
-- app_internal.store_day — A-162 (O-01 D M1 row 35)
-- The calendar day a Store's clock reads at p_at: Edmonton's at v1, whatever the
-- server's or the session's zone. Callers pass pg_catalog.now(); taking the instant
-- as an argument lets a test name the instant (a transaction cannot move its clock).
-- Internal (A-139): run as its caller, execute granted to nobody.
-- ════════════════════════════════════════════════════════════════════════════
create function app_internal.store_day(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone 'America/Edmonton')::date
$$;
revoke execute on function app_internal.store_day(timestamptz) from public;   -- A-103, A-107; no grant (A-139)

-- ════════════════════════════════════════════════════════════════════════════
-- store_create — O (O-01 d1, d2)
-- ════════════════════════════════════════════════════════════════════════════
create function app.store_create(
  p_actor_user_id        uuid,
  p_actor_initials       text,
  p_request_id           uuid,
  p_terminal_id          uuid default null,
  p_manager_pin          text default null,
  p_trading_name         text default null,
  p_store_account_email  text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id     uuid := authz.org_id();
  v_h          jsonb;
  v_actor_id   uuid;
  v_by_id      uuid;
  v_by_role    text;
  v_principal  text;
  v_terminal   uuid;
  v_entry      jsonb;
  v_name       text;
  v_email      text;
  v_id         uuid := pg_catalog.gen_random_uuid();
  v_position   integer;
  v_number     integer;
  v_cad        uuid := pg_catalog.gen_random_uuid();
  v_usd        uuid := pg_catalog.gen_random_uuid();
  v_tax_group  uuid := pg_catalog.gen_random_uuid();
begin
  if v_org_id is null then
    raise exception 'no_tenant' using errcode = '28000';
  end if;
  -- ── Header (A-103, held once: app_internal.header) ──
  v_h := app_internal.header(p_actor_user_id, p_actor_initials, p_request_id, p_terminal_id, p_manager_pin);
  if v_h ? 'code' then
    return v_h;
  end if;
  v_actor_id := (v_h ->> 'actor_user_id')::uuid;
  v_by_id := (v_h ->> 'by_user_id')::uuid;
  v_by_role := v_h ->> 'by_role';
  v_principal := v_h ->> 'principal';
  v_terminal := (v_h ->> 'terminal_id')::uuid;
  v_entry := v_h -> 'entry';
  -- O (§6; O-01 d1): an Owner, refused by name — a Manager's PIN resolves and is refused here.
  if v_by_role <> 'owner' then
    raise exception 'role_refused' using errcode = '42501', detail = 'owner';
  end if;

  -- ── Arguments (O-01 d2; conventions §5: trimmed space, tab, line feed, carriage return) ──
  v_name := nullif(pg_catalog.btrim(p_trading_name, E' \t\n\r'), '');
  if v_name is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_trading_name';
  end if;
  v_email := nullif(pg_catalog.btrim(p_store_account_email, E' \t\n\r'), '');
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_store_account_email';
  end if;

  -- ── Body ──
  -- A-138 step 1a, A-142, A-144: the Organization's row, before the position is read
  -- and before anything is written — two Owners creating at once serialise here.
  perform 1 from public.organizations o where o.id = v_org_id for no key update;
  -- O-01 d18: an address already held inside the Organization — by any of its
  -- people, active or not, or by another of its Stores — compared trimmed and
  -- without regard to case on both sides. After the lock (so two creations with
  -- one address cannot both pass), before the position and before any write.
  if exists (select 1 from public.users u where u.org_id = v_org_id and pg_catalog.lower(pg_catalog.btrim(u.email, E' \t\n\r')) = pg_catalog.lower(v_email))
     or exists (select 1 from public.stores s where s.org_id = v_org_id and pg_catalog.lower(pg_catalog.btrim(s.store_account_email, E' \t\n\r')) = pg_catalog.lower(v_email)) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_store_account_email';
  end if;
  -- A-140, A-141: the authoriser, after the last lock and the act's own refusals —
  -- still an active Owner. An Owner demoted while this call waited is refused here.
  perform app_internal.authoriser_recheck(v_org_id, v_by_id, 'owner', null, false);
  -- A-142: the position is the Organization's highest plus one, under its lock.
  select coalesce(max(s.position), 0) + 1 into v_position from public.stores s where s.org_id = v_org_id;

  -- ── Writes ──
  -- O-01 d2: the Store, active, no store account yet (A-87, A-91). The Store ID is
  -- the identity's (A-142): no function supplies it.
  insert into public.stores (id, org_id, trading_name, store_account_email, position)
  values (v_id, v_org_id, v_name, v_email, v_position)
  returning store_number into v_number;
  -- O-01 d5: on the Store.
  update public.stores s
     set log = s.log || jsonb_build_array(v_entry || jsonb_build_object(
           'action', 'store_created', 'before', null,
           'after', jsonb_build_object('trading_name', v_name, 'store_number', v_number::text,
                                       'position', v_position, 'store_account_email', v_email)))
   where s.id = v_id and s.org_id = v_org_id;
  -- O-01 d16: and on the Organization, the same act, naming the Store.
  update public.organizations o
     set log = o.log || jsonb_build_array(v_entry || jsonb_build_object(
           'action', 'store_created', 'before', null,
           'after', jsonb_build_object('store_id', v_id, 'trading_name', v_name, 'store_number', v_number::text,
                                       'position', v_position)))
   where o.id = v_org_id;

  -- A-112, §11 "The first real shop's settings": literals in this body, which M2
  -- replaces. A-94: every row carries the request, the terminal and the principal.
  -- M-06 d33, d34, d59, d61, A-158: CAD one to one (the home currency), USD at 1.3,
  -- each last set on the Store's day (A-162: Edmonton's, not the server's).
  insert into public.currencies (id, org_id, store_id, code, rate_ppm, rate_set_on, active, request_id, terminal_id, principal)
  values (v_cad, v_org_id, v_id, 'CAD', 1000000, app_internal.store_day(pg_catalog.now()), true, p_request_id, v_terminal, v_principal),
         (v_usd, v_org_id, v_id, 'USD', 1300000, app_internal.store_day(pg_catalog.now()), true, p_request_id, v_terminal, v_principal);
  -- M-06 d14: one tax group, Alberta / AB (tax types and cells are M2's, A-53).
  insert into public.tax_groups (id, org_id, store_id, name, short_name, active, request_id, terminal_id, principal)
  values (v_tax_group, v_org_id, v_id, 'Alberta', 'AB', true, p_request_id, v_terminal, v_principal);
  -- M-06 d22, d23, d26, d72, A-157: the first shop's tenders, each active; one rounding.
  insert into public.tender_types (org_id, store_id, name, behavior, active, request_id, terminal_id, principal)
  select v_org_id, v_id, t.name, t.behavior::public.tender_behavior, true, p_request_id, v_terminal, v_principal
    from (values ('Cash', 'cash'), ('Debit', 'card'), ('Visa', 'card'), ('Mastercard', 'card'), ('Amex', 'card'),
                 ('Cheque', 'card'), ('E-transfer', 'card'), ('On account', 'store_credit'), ('Gift card', 'gift_card'),
                 ('Pay-out', 'payout'), ('Used credit', 'used_credit'), ('Cash rounding', 'rounding')) t(name, behavior);
  -- M-06 d44, d40, d41, d50, d25, d64, d46, d74, d77; A-50, A-155, A-156.
  insert into public.store_settings (
    org_id, store_id, home_currency_id, default_tax_group_id, session_lapse_seconds, price_ending_minor,
    dead_stock_days, stream_aging_days, receipt_width, drawer_policy, fiscal_year_end,
    legal_name, address_line1, city, province, postal_code, website, note_1, receipt_layout,
    request_id, terminal_id, principal)
  values (
    v_org_id, v_id, v_cad, v_tax_group, 300, 99,
    180, 14, '80mm', 'every_sale', '03-31',
    'Hot Wax', '114 10 St NW', 'Calgary', 'AB', 'T2N 1V3', 'https://hotwaxrecords.ca/',
    'Hot Wax provides new and used LPs, CDs, cassettes, 10″s, 7″s, turntables and turntable supplies. We pride ourselves on our refined collection and deep back catalogue. If you can’t find what you’re looking for, let us know and we will do our best to track it down!',
    '{"header": [{"element": "logo", "on": false}, {"element": "trading_name", "on": true}, {"element": "address", "on": true},
                 {"element": "phone", "on": false}, {"element": "email", "on": false}, {"element": "website", "on": true}],
      "footer": [{"element": "refund_policy", "on": false}, {"element": "note_1", "on": true}, {"element": "note_2", "on": false},
                 {"element": "discogs", "on": false}, {"element": "instagram", "on": false}, {"element": "facebook", "on": false},
                 {"element": "tiktok", "on": false}, {"element": "bandcamp", "on": false}]}'::jsonb,
    p_request_id, v_terminal, v_principal);

  -- A-52, A-112, A-164: one settings_log row per store_settings column written, null
  -- values included, keyed by the column alone; one per configuration row, keyed by
  -- its table with record_id naming it — before null, after the value; both names (M-04 d4).
  insert into public.settings_log (org_id, store_id, actor_user_id, manager_user_id, key, record_id, before, after, request_id, terminal_id, principal)
  select v_org_id, v_id, v_actor_id, v_by_id, e.key, null, null, e.value, p_request_id, v_terminal, v_principal
    from public.store_settings ss,
         jsonb_each(to_jsonb(ss) - array['org_id', 'store_id', 'request_id', 'terminal_id', 'principal']) e
   where ss.org_id = v_org_id and ss.store_id = v_id;
  insert into public.settings_log (org_id, store_id, actor_user_id, manager_user_id, key, record_id, before, after, request_id, terminal_id, principal)
  select v_org_id, v_id, v_actor_id, v_by_id, 'currencies', c.id, null::jsonb,
         to_jsonb(c) - array['org_id', 'store_id', 'request_id', 'terminal_id', 'principal'], p_request_id, v_terminal, v_principal
    from public.currencies c where c.org_id = v_org_id and c.store_id = v_id
  union all
  select v_org_id, v_id, v_actor_id, v_by_id, 'tax_groups', g.id, null::jsonb,
         to_jsonb(g) - array['org_id', 'store_id', 'request_id', 'terminal_id', 'principal'], p_request_id, v_terminal, v_principal
    from public.tax_groups g where g.org_id = v_org_id and g.store_id = v_id
  union all
  select v_org_id, v_id, v_actor_id, v_by_id, 'tender_types', t.id, null::jsonb,
         to_jsonb(t) - array['org_id', 'store_id', 'request_id', 'terminal_id', 'principal'], p_request_id, v_terminal, v_principal
    from public.tender_types t where t.org_id = v_org_id and t.store_id = v_id;

  -- E-01 d36, d43: on a personal session the Store the Owner creates becomes their
  -- pick; at the till nobody's pick moves (the pick is a personal session's).
  if v_principal = 'person' then
    update public.users u set selected_store_id = v_id where u.id = v_actor_id and u.org_id = v_org_id;
  end if;

  -- StoreCreateOutput: the Store ID as seven-digit text (A-142), the settings the
  -- fake's FIRST_SHOP_SETTINGS names (A-50: the lapse in minutes).
  return jsonb_build_object('store_id', v_id, 'store_number', v_number::text, 'position', v_position,
                            'settings', jsonb_build_object('province', 'AB', 'currency', 'CAD', 'fiscal_year_end', '03-31',
                                                           'receipt_width', '80mm', 'session_lapse_minutes', 5));
end
$$;

-- ════════════════════════════════════════════════════════════════════════════
-- store_account_reset — O (O-01 d3, d15)
-- ════════════════════════════════════════════════════════════════════════════
create function app.store_account_reset(
  p_actor_user_id  uuid,
  p_actor_initials text,
  p_request_id     uuid,
  p_terminal_id    uuid default null,
  p_manager_pin    text default null,
  p_store_id       uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id   uuid := authz.org_id();
  v_h        jsonb;
  v_by_id    uuid;
  v_by_role  text;
  v_entry    jsonb;
  v_s        record;
begin
  if v_org_id is null then
    raise exception 'no_tenant' using errcode = '28000';
  end if;
  -- ── Header (A-103, held once: app_internal.header) ──
  v_h := app_internal.header(p_actor_user_id, p_actor_initials, p_request_id, p_terminal_id, p_manager_pin);
  if v_h ? 'code' then
    return v_h;
  end if;
  v_by_id := (v_h ->> 'by_user_id')::uuid;
  v_by_role := v_h ->> 'by_role';
  v_entry := v_h -> 'entry';
  -- O (§6; O-01 d1): an Owner, refused by name.
  if v_by_role <> 'owner' then
    raise exception 'role_refused' using errcode = '42501', detail = 'owner';
  end if;

  -- ── Body ──
  -- A-138 step 4: the Store's row, looked up in this Organization (A-86: another
  -- Organization's Store, or none, is not_found).
  select s.id, s.store_account_email, s.auth_user_id into v_s
    from public.stores s where s.id = p_store_id and s.org_id = v_org_id for no key update;
  if v_s.id is null then
    raise exception 'not_found' using errcode = 'WX404';
  end if;
  -- A-140, A-141: the authoriser, after the last lock and the act's own lookup.
  perform app_internal.authoriser_recheck(v_org_id, v_by_id, 'owner', null, false);

  -- ── Writes ──
  -- O-01 d3, A-93: logged as changed, never as a value — no before, no after.
  update public.stores s
     set log = s.log || jsonb_build_array(v_entry || jsonb_build_object('action', 'store_account_reset'))
   where s.id = v_s.id and s.org_id = v_org_id;
  -- A-91: the Server Action resets the password of the account returned here, or
  -- creates one at this address when none is linked (O-01 d15: a null auth_user_id).
  return jsonb_build_object('store_id', v_s.id, 'store_account_email', v_s.store_account_email, 'auth_user_id', v_s.auth_user_id);
end
$$;

-- ════════════════════════════════════════════════════════════════════════════
-- store_account_email_set — S (A-90, A-159; O-01 d17, d18)
-- ════════════════════════════════════════════════════════════════════════════
create function app.store_account_email_set(
  p_actor_user_id        uuid,
  p_request_id           uuid,
  p_store_id             uuid,
  p_store_account_email  text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry   jsonb;
  v_email   text;
  v_org_id  uuid;
  v_s       record;
begin
  -- ── Header (A-113) ──
  if authz.principal() is distinct from 'sysadmin' then
    raise exception 'role_refused' using errcode = '42501', detail = 'sysadmin';
  end if;
  if p_actor_user_id is distinct from
     nullif(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid then
    raise exception 'actor_mismatch' using errcode = '28000';
  end if;
  -- A-110: an active row.
  if not exists (select 1 from public.system_administrators a where a.auth_user_id = p_actor_user_id and a.active) then
    raise exception 'role_refused' using errcode = '42501', detail = 'sysadmin';
  end if;
  v_entry := jsonb_build_object('at', pg_catalog.now(), 'actor_user_id', p_actor_user_id, 'manager_user_id', null,
                                'request_id', p_request_id, 'terminal_id', null, 'principal', 'sysadmin');   -- A-94, A-110

  -- ── Arguments (conventions §5; the fake's refusals) ──
  if p_store_id is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_store_id';
  end if;
  v_email := nullif(pg_catalog.btrim(p_store_account_email, E' \t\n\r'), '');
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_store_account_email';
  end if;

  -- ── Body ──
  -- The sysadmin holds no tenant claim: the Store's own row names its Organization.
  select s.org_id into v_org_id from public.stores s where s.id = p_store_id;
  if v_org_id is null then
    raise exception 'not_found' using errcode = 'WX404';
  end if;
  -- A-138 step 1a, A-144: the Organization's row (organizations.log is appended
  -- below); then step 4, A-159: the Store's row FOR UPDATE.
  perform 1 from public.organizations o where o.id = v_org_id for no key update;
  select s.id, s.org_id, s.store_account_email, s.auth_user_id into v_s
    from public.stores s where s.id = p_store_id for update;
  -- O-01 d18 (amending A-159): an address held inside the Store's Organization — by
  -- any of its people, active or not, or another of its Stores — is refused, the
  -- Store itself excepted; before the linked check.
  if exists (select 1 from public.users u where u.org_id = v_s.org_id and pg_catalog.lower(pg_catalog.btrim(u.email, E' \t\n\r')) = pg_catalog.lower(v_email))
     or exists (select 1 from public.stores s where s.org_id = v_s.org_id and s.id <> p_store_id
                   and pg_catalog.lower(pg_catalog.btrim(s.store_account_email, E' \t\n\r')) = pg_catalog.lower(v_email)) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_store_account_email';
  end if;
  -- A-159, A-128: once linked, the address is the store account's.
  if v_s.auth_user_id is not null then
    raise exception 'invalid_state' using errcode = 'WX409', detail = 'linked';
  end if;
  -- A-140, A-141: the System Administrator read again, after the last lock and the
  -- act's own refusals, before the first write.
  if not exists (select 1 from public.system_administrators a where a.auth_user_id = p_actor_user_id and a.active) then
    raise exception 'role_refused' using errcode = '42501', detail = 'sysadmin';
  end if;

  -- ── Writes ── O-01 d5, d16; S-01 d3: on the Store, and on the Organization.
  update public.stores s set store_account_email = v_email, log = s.log || jsonb_build_array(v_entry || jsonb_build_object(
           'action', 'store_account_email_set',
           'before', jsonb_build_object('store_account_email', v_s.store_account_email),
           'after', jsonb_build_object('store_account_email', v_email)))
   where s.id = v_s.id;
  update public.organizations o
     set log = o.log || jsonb_build_array(v_entry || jsonb_build_object(
           'action', 'store_account_email_set',
           'before', jsonb_build_object('store_id', v_s.id, 'store_account_email', v_s.store_account_email),
           'after', jsonb_build_object('store_id', v_s.id, 'store_account_email', v_email)))
   where o.id = v_s.org_id;
  -- A-159, A-91: no Auth call here or after; the Owner's store_account_reset then
  -- creates the account at this address (O-01 d15).
  return jsonb_build_object('store_id', v_s.id, 'store_account_email', v_email);
end
$$;

-- A-103, A-107: the two O functions revoked from public and granted to
-- authenticated alone; A-90: the S function to the sysadmin role alone.
revoke execute on function app.store_create(uuid, text, uuid, uuid, text, text, text)        from public;
grant  execute on function app.store_create(uuid, text, uuid, uuid, text, text, text)        to authenticated;
revoke execute on function app.store_account_reset(uuid, text, uuid, uuid, text, uuid)       from public;
grant  execute on function app.store_account_reset(uuid, text, uuid, uuid, text, uuid)       to authenticated;
revoke execute on function app.store_account_email_set(uuid, uuid, uuid, text)               from public;
grant  execute on function app.store_account_email_set(uuid, uuid, uuid, text)               to sysadmin;

reset role;
