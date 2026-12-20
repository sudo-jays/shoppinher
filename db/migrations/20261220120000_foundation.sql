-- Shoppinher Phase 0 foundation on plain PostgreSQL (docs/DESIGN.md §4, §5, §9.1, §11.2, §11.4, §13)
-- Tables: branches, staff_profiles, staff_roles, staff_branches, staff_sessions, staff_invites,
--         settings, counters, audit_log
-- Functions: set_updated_at, is_staff, is_owner, next_counter, next_code, audit_trigger,
--            prevent_last_owner_removal, prevent_last_owner_deactivation, set_staff_access

create type public.staff_role as enum ('owner', 'cashier', 'florist');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Branches
-- ---------------------------------------------------------------------------
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{2,8}$'),
  name text not null check (length(trim(name)) > 0),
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
  constraint branches_active_range check (active_to is null or active_from is null or active_to >= active_from)
);

create trigger branches_updated_at before update on public.branches
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Staff accounts (email/password identity, roles, branches)
-- ---------------------------------------------------------------------------
create table public.staff_profiles (
  user_id uuid primary key default gen_random_uuid(),
  email text not null check (length(trim(email)) > 0),
  password_hash text,
  full_name text not null default '',
  mobile text,
  default_branch_id uuid references public.branches (id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index staff_profiles_email_lower_idx on public.staff_profiles (lower(email));

alter table public.branches
  add constraint branches_created_by_fkey
  foreign key (created_by) references public.staff_profiles (user_id);

create trigger staff_profiles_updated_at before update on public.staff_profiles
  for each row execute function public.set_updated_at();

create table public.staff_roles (
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  role public.staff_role not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles (user_id),
  primary key (user_id, role)
);

create table public.staff_branches (
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles (user_id),
  primary key (user_id, branch_id)
);

create index staff_branches_branch_idx on public.staff_branches (branch_id);

create table public.staff_sessions (
  token_hash text primary key,
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index staff_sessions_user_idx on public.staff_sessions (user_id);
create index staff_sessions_expires_idx on public.staff_sessions (expires_at);

create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles (user_id)
);

create index staff_invites_user_idx on public.staff_invites (user_id);

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_staff(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_profiles p
    join public.staff_roles r on r.user_id = p.user_id
    where p.user_id = p_user_id
      and p.is_active
  );
$$;

create or replace function public.is_owner(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_profiles p
    join public.staff_roles r on r.user_id = p.user_id
    where p.user_id = p_user_id
      and p.is_active
      and r.role = 'owner'
  );
$$;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff_profiles (user_id)
);

create trigger settings_updated_at before update on public.settings
  for each row execute function public.set_updated_at();

insert into public.settings (key, value) values
  ('pickup_min_downpayment_pct', '50'),
  ('unpaid_expiry_hours', '24'),
  ('unpaid_expiry_hours_peak', '6'),
  ('quote_expiry_hours', '24'),
  ('peak_mode', 'false'),
  ('peak_minimal_emails', 'true'),
  ('require_email_otp', 'true'),
  ('storefront_mode', '"coming_soon"'),
  ('default_misc_cost', '0'),
  ('low_margin_threshold_pct', '40'),
  ('working_days_per_month', '26'),
  ('proof_retention_months', '12'),
  ('timezone', '"Asia/Manila"'),
  ('currency', '"PHP"'),
  ('map_tile_url', '"https://tile.openstreetmap.org/{z}/{x}/{y}.png"'),
  ('shop_profile', '{"name": "Shoppinher", "tagline": "Floral crafts & personalized gifts", "city": "Roxas City, Capiz", "facebook_url": null, "messenger_url": null, "phone": null, "store_hours": null}')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Counters & code generation (§9.1)
-- ---------------------------------------------------------------------------
create table public.counters (
  scope text not null,
  scope_key text not null,
  last_value integer not null default 0,
  primary key (scope, scope_key)
);

create or replace function public.next_counter(p_scope text, p_key text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next integer;
begin
  insert into public.counters as c (scope, scope_key, last_value)
  values (p_scope, p_key, 1)
  on conflict (scope, scope_key) do update set last_value = c.last_value + 1
  returning c.last_value into v_next;
  return v_next;
end;
$$;

create or replace function public.next_code(
  p_scope text,
  p_prefix text,
  p_width integer,
  p_at timestamptz default now()
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := to_char(p_at at time zone 'Asia/Manila', 'YYMMDD');
  v_seq integer := public.next_counter(p_scope, v_key);
begin
  return p_prefix || '-' || v_key || '-' || lpad(v_seq::text, greatest(p_width, length(v_seq::text)), '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit log (§13.2) — insert-only
-- Actor comes from the local transaction setting app.actor_user_id.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_user_id uuid,
  actor_kind text not null default 'staff' check (actor_kind in ('staff', 'customer', 'system')),
  branch_id uuid,
  table_name text not null,
  row_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_data jsonb,
  new_data jsonb,
  reason text
);

create index audit_log_table_row_idx on public.audit_log (table_name, row_id);
create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_actor_idx on public.audit_log (actor_user_id);

create or replace function public.prevent_audit_log_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only';
end;
$$;

create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public.prevent_audit_log_change();

create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_actor uuid := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  v_pk text := coalesce(tg_argv[0], 'id');
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;

  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return new;
  end if;

  v_row := coalesce(v_new, v_old);

  insert into public.audit_log (actor_user_id, actor_kind, branch_id, table_name, row_id, action, old_data, new_data, reason)
  values (
    v_actor,
    case when v_actor is null then 'system' else 'staff' end,
    case when v_row ? 'branch_id' then nullif(v_row ->> 'branch_id', '')::uuid end,
    tg_table_name,
    v_row ->> v_pk,
    lower(tg_op),
    v_old,
    v_new,
    nullif(current_setting('app.audit_reason', true), '')
  );

  return coalesce(new, old);
end;
$$;

create trigger branches_audit after insert or update or delete on public.branches
  for each row execute function public.audit_trigger('id');
create trigger staff_profiles_audit after insert or update or delete on public.staff_profiles
  for each row execute function public.audit_trigger('user_id');
create trigger staff_roles_audit after insert or update or delete on public.staff_roles
  for each row execute function public.audit_trigger('user_id');
create trigger staff_branches_audit after insert or update or delete on public.staff_branches
  for each row execute function public.audit_trigger('user_id');
create trigger staff_invites_audit after insert or update or delete on public.staff_invites
  for each row execute function public.audit_trigger('id');
create trigger settings_audit after insert or update or delete on public.settings
  for each row execute function public.audit_trigger('key');

-- ---------------------------------------------------------------------------
-- Last active owner guards
-- ---------------------------------------------------------------------------
create or replace function public.prevent_last_owner_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner'
     and exists (
       select 1
       from public.staff_profiles p
       where p.user_id = old.user_id
         and p.is_active
     )
     and not exists (
       select 1
       from public.staff_roles r
       join public.staff_profiles p on p.user_id = r.user_id
       where r.role = 'owner'
         and r.user_id <> old.user_id
         and p.is_active
     )
  then
    raise exception 'Cannot remove or deactivate the last active owner';
  end if;
  return old;
end;
$$;

create trigger staff_roles_keep_owner before delete on public.staff_roles
  for each row execute function public.prevent_last_owner_removal();

create or replace function public.prevent_last_owner_deactivation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_active
     and (tg_op = 'DELETE' or not new.is_active)
     and exists (
       select 1
       from public.staff_roles r
       where r.user_id = old.user_id
         and r.role = 'owner'
     )
     and not exists (
       select 1
       from public.staff_roles r
       join public.staff_profiles p on p.user_id = r.user_id
       where r.role = 'owner'
         and r.user_id <> old.user_id
         and p.is_active
     )
  then
    raise exception 'Cannot remove or deactivate the last active owner';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger staff_profiles_keep_owner before update or delete on public.staff_profiles
  for each row execute function public.prevent_last_owner_deactivation();

-- ---------------------------------------------------------------------------
-- Atomic staff access update (profile, roles, branches) — FR-SET-03
-- Mirrors src/lib/domain/staff.ts validateStaffAccess().
-- ---------------------------------------------------------------------------
create or replace function public.set_staff_access(
  p_actor_id uuid,
  p_user_id uuid,
  p_full_name text,
  p_mobile text,
  p_roles public.staff_role[],
  p_branch_ids uuid[],
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_roles public.staff_role[] := coalesce(p_roles, '{}'::public.staff_role[]);
  v_branch_ids uuid[] := coalesce(p_branch_ids, '{}'::uuid[]);
  v_target_is_active_owner boolean;
  v_other_active_owner boolean;
begin
  if not public.is_owner(p_actor_id) then
    raise exception 'Only an owner can manage staff' using errcode = '42501';
  end if;

  if not exists (select 1 from public.staff_profiles where user_id = p_user_id) then
    raise exception 'Staff member not found';
  end if;
  if coalesce(array_length(v_roles, 1), 0) = 0 then
    raise exception 'Select at least one role';
  end if;
  if coalesce(array_length(v_branch_ids, 1), 0) = 0 then
    raise exception 'Select at least one branch';
  end if;
  if exists (
    select 1
    from unnest(v_branch_ids) as b(id)
    where not exists (select 1 from public.branches br where br.id = b.id)
  ) then
    raise exception 'Unknown branch selected';
  end if;

  select exists (
    select 1
    from public.staff_profiles p
    join public.staff_roles r on r.user_id = p.user_id
    where p.user_id = p_user_id
      and p.is_active
      and r.role = 'owner'
  ) into v_target_is_active_owner;

  select exists (
    select 1
    from public.staff_profiles p
    join public.staff_roles r on r.user_id = p.user_id
    where p.user_id <> p_user_id
      and p.is_active
      and r.role = 'owner'
  ) into v_other_active_owner;

  if v_target_is_active_owner
     and (not p_is_active or not ('owner' = any(v_roles)))
     and not v_other_active_owner
  then
    raise exception 'Cannot remove or deactivate the last active owner';
  end if;

  update public.staff_profiles
  set full_name = trim(coalesce(p_full_name, '')),
      mobile = nullif(trim(coalesce(p_mobile, '')), ''),
      is_active = p_is_active
  where user_id = p_user_id;

  delete from public.staff_roles
  where user_id = p_user_id
    and role <> all(v_roles);
  insert into public.staff_roles (user_id, role, created_by)
  select p_user_id, r, p_actor_id
  from unnest(v_roles) as r
  on conflict (user_id, role) do nothing;

  delete from public.staff_branches
  where user_id = p_user_id
    and branch_id <> all(v_branch_ids);
  insert into public.staff_branches (user_id, branch_id, created_by)
  select p_user_id, b, p_actor_id
  from unnest(v_branch_ids) as b
  on conflict (user_id, branch_id) do nothing;

  if not p_is_active then
    delete from public.staff_sessions where user_id = p_user_id;
    delete from public.staff_invites where user_id = p_user_id and used_at is null;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Seed: main branch
-- ---------------------------------------------------------------------------
insert into public.branches (code, name, address, accepts_online_pickup)
values ('MAIN', 'Shoppinher Main', 'Roxas City, Capiz', true)
on conflict (code) do nothing;
