-- O-01 D M1 — the schema half of store_create: the Store's two system-minted
-- identifiers on `stores` (A-142), `stores_identity` carrying them (A-90), and
-- the M1 settings tables A-53 and A-112 place with M1 — store_settings,
-- tender_types, currencies, tax_groups — with settings_log (A-52). Tables only:
-- the functions are 20261129024725's (A-104: tables and functions never share a
-- migration). Out of this file: store_counters (M4 D's, §5's Tenancy row) and
-- M2's settings tables (A-112: M2 replaces store_create's body).
--
-- Every new table: Supabase's default grants revoked (A-118); `select` to
-- `authenticated` under §5's Store-dimensioned shape (the shell reads the lapse,
-- A-50; the till and M-06's screens the rest; settings_log is readable as its
-- record is, A-95 — settled at the order's approval, row 5); every policy `for
-- select`; waxworks_app holds select, insert, update and no delete — referenced
-- settings are deactivated, never deleted (M-06 d9, A-137's bound). Each carries
-- org_id and store_id with a composite foreign key to stores (org_id, id) (A-86),
-- and the correlation columns §5 gives every artifact and log row (A-94). Their
-- terminal_id carries no foreign key: store_create at Store A's till writes
-- Store B's rows, so the terminal is of another Store than the row.

-- ── stores: the Store ID and the position (A-142; O-01 d2, M-06 d47, d70) ───
-- The Store ID: one global identity sequence from 1000001, unique across every
-- Organization, in [1000000, 9999999], written by no function — `generated
-- always`, so no insert can supply it. The position: the Organization's highest
-- plus one, minted by store_create under the Organization's row lock (A-138
-- step 1a). `not null` with no default: no Store existed before this order — no
-- function wrote one — so the column is added to an empty table everywhere.
alter table public.stores
  add column store_number integer generated always as identity
    (start with 1000001 minvalue 1000000 maxvalue 9999999 no cycle),
  add column position integer not null;
alter table public.stores
  add constraint stores_store_number_key unique (store_number),
  add constraint stores_store_number_range check (store_number between 1000000 and 9999999),
  add constraint stores_org_id_position_key unique (org_id, position);
-- A-142: "its migration revokes Supabase's default grants on the identity's
-- sequence as A-118 does for tables". Observed in this build (the order's row 11,
-- verify-in-build b): Supabase granted the new sequence rwU to anon,
-- authenticated and service_role. waxworks_app's insert needs no grant on it
-- (verify-in-build a): an identity column's nextval is the table's, not the caller's.
revoke all on sequence public.stores_store_number_seq from anon, authenticated, service_role;

-- A-90 as A-142 amends it: the sysadmin role reads both through the view. Columns
-- are appended (create or replace keeps the view's grants and its earlier columns).
create or replace view public.stores_identity as
  select s.id, s.org_id, s.trading_name, s.store_account_email, s.active, s.store_number, s.position
    from public.stores s
   where authz.principal() = 'sysadmin';

-- ── tender behaviors (§5.1: behavior is code, the name is data; M-06 d4, d22, d26) ──
create type public.tender_behavior as enum
  ('cash', 'card', 'store_credit', 'gift_card', 'payout', 'used_credit', 'rounding');

-- ── currencies (M-06 d33, d34, d59, d61; A-158) ─────────────────────────────
-- One row per currency per Store, its one current rate home-per-foreign as an
-- integer of parts per million (A-158; the home currency's own row 1000000), and
-- the calendar day it was last set (d33; a `date`, E-02 d58).
create table public.currencies (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  store_id    uuid not null,
  code        text not null check (code ~ '^[A-Z]{3}$'),
  rate_ppm    bigint not null check (rate_ppm > 0),
  rate_set_on date not null,
  active      boolean not null default true,         -- M-06 d9
  request_id  uuid,                                  -- A-94
  terminal_id uuid,
  principal   text check (principal in ('store', 'person', 'sysadmin', 'service')),
  unique (org_id, store_id, id),
  unique (org_id, store_id, code),                   -- M-06 d33: one current rate per currency
  foreign key (org_id, store_id) references public.stores (org_id, id)
);
revoke all on public.currencies from anon, authenticated, service_role;
grant select on public.currencies to authenticated;
grant select, insert, update on public.currencies to waxworks_app;
alter table public.currencies enable row level security;
create policy store_isolation on public.currencies for select
  using (org_id = authz.org_id() and store_id = authz.store_id() and authz.store_reachable());

-- ── tax_groups (M-06 d14; §5.1's tax paragraph) ─────────────────────────────
-- A jurisdiction or customer class carrying a ShortName. Its cells, tax types and
-- product tax codes are M2's (A-53, A-112).
create table public.tax_groups (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  store_id    uuid not null,
  name        text not null,
  short_name  text not null,
  active      boolean not null default true,         -- M-06 d9
  request_id  uuid,                                  -- A-94
  terminal_id uuid,
  principal   text check (principal in ('store', 'person', 'sysadmin', 'service')),
  unique (org_id, store_id, id),
  foreign key (org_id, store_id) references public.stores (org_id, id)
);
revoke all on public.tax_groups from anon, authenticated, service_role;
grant select on public.tax_groups to authenticated;
grant select, insert, update on public.tax_groups to waxworks_app;
alter table public.tax_groups enable row level security;
create policy store_isolation on public.tax_groups for select
  using (org_id = authz.org_id() and store_id = authz.store_id() and authz.store_reachable());

-- ── tender_types (M-06 d22, d23, d26, d72; §5.1; A-157) ────────────────────
-- A name plus one of the seven behaviors; many may share one (d22). No `code`
-- (retired by A-64 and M-06 d58) and no `selectable` (A-157). Never selectable is
-- held at the schema in two of A-157's three points: one rounding tender per
-- Store, and it always active. The third — sale_tender refusing a caller-named
-- rounding tender — is M4's.
create table public.tender_types (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  store_id    uuid not null,
  name        text not null,
  behavior    public.tender_behavior not null,
  active      boolean not null default true,         -- M-06 d23
  request_id  uuid,                                  -- A-94
  terminal_id uuid,
  principal   text check (principal in ('store', 'person', 'sysadmin', 'service')),
  constraint tender_types_rounding_active check (behavior <> 'rounding' or active),   -- A-157
  unique (org_id, store_id, id),
  foreign key (org_id, store_id) references public.stores (org_id, id)
);
create unique index tender_types_one_rounding on public.tender_types (org_id, store_id) where behavior = 'rounding';   -- A-157
revoke all on public.tender_types from anon, authenticated, service_role;
grant select on public.tender_types to authenticated;
grant select, insert, update on public.tender_types to waxworks_app;
alter table public.tender_types enable row level security;
create policy store_isolation on public.tender_types for select
  using (org_id = authz.org_id() and store_id = authz.store_id() and authz.store_reachable());

-- ── store_settings (§5's Tenancy row; M-06 d14, d25, d34, d40, d41, d44, d45,
--    d46, d50, d64, d73–d78; A-49, A-50, A-56, A-155, A-156) ─────────────────
-- One row per Store. The Store ID and position are shown in Store details, not
-- held here (A-142, M-06 d47); the trading name is held on stores, where the
-- Owner typed it at Create Store (O-01 d2; §11), and the legal name here (d46).
-- No tax registration number: it is the tax type's (M-06 d48, d75), with M2.
create table public.store_settings (
  org_id                uuid not null,
  store_id              uuid not null,
  home_currency_id      uuid not null,               -- M-06 d34
  default_tax_group_id  uuid not null,               -- M-06 d14
  session_lapse_seconds integer not null default 300 check (session_lapse_seconds > 0),   -- A-50, M-06 d45
  price_ending_minor    bigint not null,             -- A-49, M-06 d44: one ending, minor units (99 = .99)
  dead_stock_days       integer not null,            -- M-06 d40
  stream_aging_days     integer not null,            -- M-06 d41
  receipt_width         text not null check (receipt_width in ('80mm', '58mm', 'letter')),          -- M-06 d50
  drawer_policy         text not null check (drawer_policy in ('every_sale', 'cash_tenders', 'never')),   -- M-06 d25
  fiscal_year_end       text not null                -- M-06 d64, A-163: MM-DD (the contract's form), a real day of a non-leap year
                          check (case when fiscal_year_end ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
                                      -- A-163's round trip through to_date, built so it cannot raise: the
                                      -- month's first day of 2001 (no leap year) plus the day less one,
                                      -- formatted back, must be the value given — 02-29, 02-30, 04-31 are not.
                                      -- (to_date of the whole value raises 22008 on 02-30 instead of
                                      -- failing the check, and reads 00-10 as January, so it is not used so.)
                                      then pg_catalog.to_char(pg_catalog.to_date('2001-' || substr(fiscal_year_end, 1, 2) || '-01', 'YYYY-MM-DD')
                                                              + (substr(fiscal_year_end, 4, 2)::integer - 1), 'MM-DD') = fiscal_year_end
                                      else false end),
  legal_name            text,                        -- M-06 d46
  address_line1         text,                        -- A-155
  address_line2         text,
  city                  text,
  province              text check (province in ('AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT')),   -- A-155
  postal_code           text,
  phone                 text,                        -- A-156, M-06 d73
  email                 text,
  website               text,                        -- M-06 d46
  logo_path             text,                        -- A-56, M-06 d51: an object path, not a URL
  refund_policy         text,                        -- M-06 d74
  note_1                text,
  note_2                text,
  discogs               text,                        -- M-06 d76, d78: the handle or name alone
  instagram             text,
  facebook              text,
  tiktok                text,
  bandcamp              text,
  -- A-156: {"header": [{"element", "on"}, …], "footer": […]} — each of the
  -- fourteen elements exactly once across the two lists (fourteen entries, every
  -- element present: so none twice and none unknown), no other region, and each
  -- entry's `on` a boolean, its one on/off.
  receipt_layout        jsonb not null,
  request_id            uuid,                        -- A-94
  terminal_id           uuid,
  principal             text check (principal in ('store', 'person', 'sysadmin', 'service')),
  constraint store_settings_receipt_layout_check check (
        jsonb_typeof(receipt_layout) = 'object'
    and receipt_layout ?& array['header', 'footer']
    and (receipt_layout - 'header' - 'footer') = '{}'::jsonb
    and jsonb_typeof(receipt_layout -> 'header') = 'array'
    and jsonb_typeof(receipt_layout -> 'footer') = 'array'
    and jsonb_array_length(receipt_layout -> 'header') + jsonb_array_length(receipt_layout -> 'footer') = 14
    -- Each entry tested as itself (findings 1 and 16, review 2026-11-28). `strict` paths:
    -- lax mode unwraps an array-valued element, and a lax filter unwraps an array-valued
    -- entry and tests the objects inside it, while jsonb_array_length counts it once.
    -- In strict mode `[*]` yields each entry and nothing inside it, and a filter whose
    -- predicate meets a missing key is unknown, so the entry is not selected.
    -- (silent => true: a structural error outside a filter yields no item, not an error;
    -- the typeof checks above already refuse a non-array region.)
    -- Every one of the fourteen entries is an object whose `on` is a boolean:
    and jsonb_array_length(jsonb_path_query_array(receipt_layout,
          'strict $.*[*] ? (@.type() == "object" && @.on.type() == "boolean")', '{}', true)) = 14
    -- and an object whose element is a string — fourteen strings that together hold all
    -- fourteen names, so none is twice and none unknown:
    and jsonb_array_length(jsonb_path_query_array(receipt_layout,
          'strict $.*[*] ? (@.type() == "object" && @.element.type() == "string").element', '{}', true)) = 14
    and jsonb_path_query_array(receipt_layout,
          'strict $.*[*] ? (@.type() == "object" && @.element.type() == "string").element', '{}', true)
        @> '["logo", "trading_name", "address", "phone", "email", "website", "refund_policy", "note_1",
             "note_2", "discogs", "instagram", "facebook", "tiktok", "bandcamp"]'::jsonb
  ),
  primary key (org_id, store_id),
  foreign key (org_id, store_id) references public.stores (org_id, id),
  foreign key (org_id, store_id, home_currency_id) references public.currencies (org_id, store_id, id),
  foreign key (org_id, store_id, default_tax_group_id) references public.tax_groups (org_id, store_id, id)
);
revoke all on public.store_settings from anon, authenticated, service_role;
grant select on public.store_settings to authenticated;
grant select, insert, update on public.store_settings to waxworks_app;
alter table public.store_settings enable row level security;
create policy store_isolation on public.store_settings for select
  using (org_id = authz.org_id() and store_id = authz.store_id() and authz.store_reachable());

-- ── settings_log (A-52; A-86 per Store; A-94) ──────────────────────────────
-- One row per key touched — a store_settings column as `store_settings.<column>`,
-- or a configuration row as its table, naming the row in record_id (the order's
-- row 15, settled at approval: one row per key) — with actor, authoriser, time,
-- and the values before and after.
create table public.settings_log (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  store_id        uuid not null,
  at              timestamptz not null default now(),
  actor_user_id   uuid,
  manager_user_id uuid,                              -- M-04 d4: both names
  key             text not null,
  record_id       uuid,
  before          jsonb,
  after           jsonb,
  request_id      uuid,                              -- A-94
  terminal_id     uuid,
  principal       text check (principal in ('store', 'person', 'sysadmin', 'service')),
  foreign key (org_id, store_id) references public.stores (org_id, id),
  foreign key (org_id, actor_user_id) references public.users (org_id, id),
  foreign key (org_id, manager_user_id) references public.users (org_id, id)
);
revoke all on public.settings_log from anon, authenticated, service_role;
grant select on public.settings_log to authenticated;
grant select, insert, update on public.settings_log to waxworks_app;
alter table public.settings_log enable row level security;
create policy store_isolation on public.settings_log for select
  using (org_id = authz.org_id() and store_id = authz.store_id() and authz.store_reachable());
