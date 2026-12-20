-- Phase 0 foundation migration (MVP-1a)
-- Tables: branches, staff_profiles, staff_roles, staff_branches,
--         staff_sessions, staff_invites, settings, counters, audit_log
-- Functions/triggers: next_counter, next_code (Asia/Manila dates),
--         set_updated_at, audit_trigger, insert-only audit_log,
--         last-active-owner guards.
-- Seed: MAIN branch + §11.4 default settings.
-- Auth runtime (src/lib/auth, sessions/invites) is a separate slice (MVP-1b).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (btrim(code) <> ''),
  name text not null check (btrim(name) <> ''),
  address text,
  phone text,
  is_pop_up boolean not null default false,
  active_from date,
  active_to date,
  accepts_online_pickup boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  check (active_to is null or active_from is null or active_to >= active_from)
);

create table public.staff_profiles (
  user_id uuid primary key default gen_random_uuid(),
  email text not null check (btrim(email) <> ''),
  password_hash text,
  full_name text not null check (btrim(full_name) <> ''),
  mobile text,
  default_branch_id uuid references public.branches(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create unique index staff_profiles_email_lower_key on public.staff_profiles (lower(email));

alter table public.branches
  add constraint branches_created_by_fkey
  foreign key (created_by) references public.staff_profiles(user_id) on delete set null;

create table public.staff_roles (
  user_id uuid not null references public.staff_profiles(user_id) on delete cascade,
  role text not null check (role in ('owner', 'cashier', 'florist')),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  primary key (user_id, role)
);

create index staff_roles_role_idx on public.staff_roles (role);

create table public.staff_branches (
  user_id uuid not null references public.staff_profiles(user_id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  primary key (user_id, branch_id)
);

create index staff_branches_branch_id_idx on public.staff_branches (branch_id);

create table public.staff_sessions (
  token_hash text primary key check (length(token_hash) = 64),
  user_id uuid not null references public.staff_profiles(user_id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index staff_sessions_user_id_idx on public.staff_sessions (user_id);
create index staff_sessions_expires_at_idx on public.staff_sessions (expires_at);

create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.staff_profiles(user_id) on delete cascade,
  token_hash text not null unique check (length(token_hash) = 64),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid not null references public.staff_profiles(user_id)
);

create index staff_invites_user_id_idx on public.staff_invites (user_id);

create table public.settings (
  key text primary key check (btrim(key) <> ''),
  value jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.counters (
  scope text not null check (btrim(scope) <> ''),
  scope_key text not null check (btrim(scope_key) <> ''),
  last_value bigint not null default 0 check (last_value >= 0),
  updated_at timestamptz not null default now(),
  primary key (scope, scope_key)
);

create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_user_id uuid references public.staff_profiles(user_id) on delete set null,
  actor_kind text not null default 'system' check (actor_kind in ('staff', 'customer', 'system')),
  branch_id uuid references public.branches(id) on delete set null,
  table_name text not null,
  row_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  reason text
);

create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_table_row_idx on public.audit_log (table_name, row_id);
create index audit_log_actor_idx on public.audit_log (actor_user_id);

-- ---------------------------------------------------------------------------
-- Functions: updated_at, audit trail, codes/counters
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Generic audit trigger. Pass the primary-key column name (or comma-separated
-- columns for composite keys) as the trigger argument, e.g.
--   create trigger trg_settings_audit after insert or update or delete on
--   public.settings for each row execute function public.audit_trigger('key');
-- Actor context is supplied per transaction/statement by server code:
--   select set_config('app.actor_user_id', $1, true);  -- uuid
--   select set_config('app.actor_kind', 'staff', true); -- staff|customer|system
--   select set_config('app.branch_id', $1, true);       -- uuid
--   select set_config('app.reason', $1, true);          -- free text
-- Missing settings fall back to system actor and the row's branch_id column.
create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pk_cols text[];
  v_row jsonb;
  v_old jsonb;
  v_new jsonb;
  v_row_id text;
  v_actor_user_id uuid;
  v_actor_kind text;
  v_branch_id uuid;
  v_reason text;
begin
  if TG_OP = 'DELETE' then
    v_old := to_jsonb(OLD);
    v_row := v_old;
  elsif TG_OP = 'UPDATE' then
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_row := v_new;
  else
    v_new := to_jsonb(NEW);
    v_row := v_new;
  end if;

  v_pk_cols := string_to_array(coalesce(nullif(TG_ARGV[0], ''), 'id'), ',');
  select string_agg(v_row ->> btrim(col), ':' order by ord)
    into v_row_id
    from unnest(v_pk_cols) with ordinality as c(col, ord);

  begin
    v_actor_user_id := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  exception when others then
    v_actor_user_id := null;
  end;

  v_actor_kind := coalesce(nullif(current_setting('app.actor_kind', true), ''), 'system');
  if v_actor_kind not in ('staff', 'customer', 'system') then
    v_actor_kind := 'system';
  end if;

  begin
    v_branch_id := nullif(current_setting('app.branch_id', true), '')::uuid;
  exception when others then
    v_branch_id := null;
  end;

  if v_branch_id is null then
    begin
      v_branch_id := nullif(v_row ->> 'branch_id', '')::uuid;
    exception when others then
      v_branch_id := null;
    end;
  end if;

  v_reason := nullif(current_setting('app.reason', true), '');

  insert into public.audit_log (
    actor_user_id, actor_kind, branch_id, table_name, row_id, action,
    old_data, new_data, reason
  )
  values (
    v_actor_user_id, v_actor_kind, v_branch_id, TG_TABLE_NAME, v_row_id,
    lower(TG_OP), v_old, v_new, v_reason
  );

  if TG_OP = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'audit_log is insert-only (% is not allowed)', TG_OP;
end;
$$;

-- Atomic increment of a counter row; returns the new value.
create or replace function public.next_counter(p_scope text, p_scope_key text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_next bigint;
begin
  if p_scope is null or btrim(p_scope) = '' or p_scope_key is null or btrim(p_scope_key) = '' then
    raise exception 'next_counter requires a non-empty scope and scope_key';
  end if;

  insert into public.counters as c (scope, scope_key, last_value, updated_at)
  values (p_scope, p_scope_key, 1, now())
  on conflict (scope, scope_key)
  do update set last_value = c.last_value + 1, updated_at = now()
  returning last_value into v_next;

  return v_next;
end;
$$;

-- Issue a formatted code: <PREFIX>-<YYMMDD>-<sequence> (DESIGN §9.1).
-- p_key defaults to the current Asia/Manila day key (YYMMDD); passes a
-- specific YYMMDD when a business date differs from today.
-- Width is a minimum: sequences grow past it, never truncate.
create or replace function public.next_code(
  p_scope text,
  p_key text default null,
  p_prefix text default null,
  p_width integer default 3
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_scope text := btrim(coalesce(p_scope, ''));
  v_key text := nullif(btrim(coalesce(p_key, '')), '');
  v_prefix text := upper(btrim(coalesce(p_prefix, p_scope, '')));
  v_width integer := coalesce(p_width, 3);
  v_seq bigint;
  v_digits text;
begin
  if v_scope = '' then
    raise exception 'next_code requires a scope';
  end if;
  if v_key is null then
    v_key := to_char(now() at time zone 'Asia/Manila', 'YYMMDD');
  end if;
  if v_key !~ '^[0-9]{6}$' then
    raise exception 'next_code key must be a 6-digit YYMMDD date key, got %', v_key;
  end if;
  if v_prefix !~ '^[A-Z]{2}$' then
    raise exception 'next_code prefix must be two uppercase letters, got %', v_prefix;
  end if;
  if v_width < 1 or v_width > 9 then
    raise exception 'next_code width must be between 1 and 9, got %', v_width;
  end if;

  v_seq := public.next_counter(v_scope, v_key);
  v_digits := v_seq::text;
  if length(v_digits) < v_width then
    v_digits := lpad(v_digits, v_width, '0');
  end if;

  return v_prefix || '-' || v_key || '-' || v_digits;
end;
$$;

-- Returns the current Asia/Manila day key (YYMMDD) for callers that need the
-- same date key as next_code's default.
create or replace function public.manila_day_key(p_at timestamptz default now())
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select to_char(coalesce(p_at, now()) at time zone 'Asia/Manila', 'YYMMDD');
$$;

-- ---------------------------------------------------------------------------
-- Last-active-owner guards (FR-SET-03)
-- ---------------------------------------------------------------------------

create or replace function public.guard_last_active_owner_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    if OLD.role = 'owner'
      and exists (
        select 1 from public.staff_profiles sp
        where sp.user_id = OLD.user_id and sp.is_active
      )
      and not exists (
        select 1
        from public.staff_roles sr
        join public.staff_profiles sp on sp.user_id = sr.user_id
        where sr.role = 'owner' and sr.user_id <> OLD.user_id and sp.is_active
      )
    then
      raise exception 'Cannot remove the last active owner role';
    end if;
    return OLD;
  end if;

  if OLD.role = 'owner' and NEW.role <> 'owner'
    and exists (
      select 1 from public.staff_profiles sp
      where sp.user_id = OLD.user_id and sp.is_active
    )
    and not exists (
      select 1
      from public.staff_roles sr
      join public.staff_profiles sp on sp.user_id = sr.user_id
      where sr.role = 'owner' and sr.user_id <> OLD.user_id and sp.is_active
    )
  then
    raise exception 'Cannot remove the last active owner role';
  end if;

  return NEW;
end;
$$;

create or replace function public.guard_last_active_owner_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Staff profiles cannot be deleted; deactivate instead';
  end if;

  if OLD.is_active and not NEW.is_active
    and exists (
      select 1 from public.staff_roles sr
      where sr.user_id = OLD.user_id and sr.role = 'owner'
    )
    and not exists (
      select 1
      from public.staff_roles sr
      join public.staff_profiles sp on sp.user_id = sr.user_id
      where sr.role = 'owner' and sr.user_id <> OLD.user_id and sp.is_active
    )
  then
    raise exception 'Cannot deactivate the last active owner';
  end if;

  return NEW;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger trg_branches_updated_at
  before update on public.branches
  for each row execute function public.set_updated_at();

create trigger trg_branches_audit
  after insert or update or delete on public.branches
  for each row execute function public.audit_trigger('id');

create trigger trg_staff_profiles_updated_at
  before update on public.staff_profiles
  for each row execute function public.set_updated_at();

create trigger trg_staff_profiles_owner_guard
  before update or delete on public.staff_profiles
  for each row execute function public.guard_last_active_owner_profile();

create trigger trg_staff_profiles_audit
  after insert or update or delete on public.staff_profiles
  for each row execute function public.audit_trigger('user_id');

create trigger trg_staff_roles_owner_guard
  before update or delete on public.staff_roles
  for each row execute function public.guard_last_active_owner_role();

create trigger trg_staff_roles_audit
  after insert or update or delete on public.staff_roles
  for each row execute function public.audit_trigger('user_id,role');

create trigger trg_staff_branches_audit
  after insert or update or delete on public.staff_branches
  for each row execute function public.audit_trigger('user_id,branch_id');

create trigger trg_staff_invites_audit
  after insert or update or delete on public.staff_invites
  for each row execute function public.audit_trigger('id');

create trigger trg_settings_updated_at
  before update on public.settings
  for each row execute function public.set_updated_at();

create trigger trg_settings_audit
  after insert or update or delete on public.settings
  for each row execute function public.audit_trigger('key');

create trigger trg_audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function public.prevent_audit_log_mutation();

create trigger trg_audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function public.prevent_audit_log_mutation();

-- ---------------------------------------------------------------------------
-- Seed data (Appendix A.4 + DESIGN §11.4 defaults)
-- ---------------------------------------------------------------------------

insert into public.branches (code, name, is_pop_up, accepts_online_pickup, is_active)
values ('MAIN', 'Shoppinher Main (Roxas City)', false, true, true)
on conflict (code) do nothing;

insert into public.settings (key, value) values
  ('pickup_min_downpayment_pct', '50'::jsonb),
  ('unpaid_expiry_hours', '24'::jsonb),
  ('unpaid_expiry_hours_peak', '6'::jsonb),
  ('quote_expiry_hours', '24'::jsonb),
  ('peak_mode', 'false'::jsonb),
  ('peak_minimal_emails', 'true'::jsonb),
  ('require_email_otp', 'true'::jsonb),
  ('storefront_mode', '"coming_soon"'::jsonb),
  ('default_misc_cost', '0.00'::jsonb),
  ('low_margin_threshold_pct', '40'::jsonb),
  ('working_days_per_month', '26'::jsonb),
  ('proof_retention_months', '12'::jsonb),
  ('timezone', '"Asia/Manila"'::jsonb),
  ('currency', '"PHP"'::jsonb),
  ('map_tile_url', '"https://tile.openstreetmap.org/{z}/{x}/{y}.png"'::jsonb)
on conflict (key) do nothing;
