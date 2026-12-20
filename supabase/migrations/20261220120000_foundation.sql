-- Shoppinher Phase 0 foundation (docs/DESIGN.md §4, §5, §9.1, §11.2 Platform, §11.4, §13)
-- Tables: branches, staff_profiles, staff_roles, staff_branches, settings, counters, audit_log
-- Functions: set_updated_at, is_staff, has_role, is_owner, in_branch, next_counter, next_code,
--            audit_trigger, handle_new_auth_user

-- ---------------------------------------------------------------------------
-- Types & shared helpers
-- ---------------------------------------------------------------------------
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
  created_by uuid references auth.users (id),
  constraint branches_active_range check (active_to is null or active_from is null or active_to >= active_from)
);

create trigger branches_updated_at before update on public.branches
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
create table public.staff_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  mobile text,
  default_branch_id uuid references public.branches (id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger staff_profiles_updated_at before update on public.staff_profiles
  for each row execute function public.set_updated_at();

create table public.staff_roles (
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  role public.staff_role not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  primary key (user_id, role)
);

create table public.staff_branches (
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  primary key (user_id, branch_id)
);

create index staff_branches_branch_idx on public.staff_branches (branch_id);

-- ---------------------------------------------------------------------------
-- Authorization helpers (used by RLS policies)
-- ---------------------------------------------------------------------------
create or replace function public.has_role(p_role public.staff_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_roles r
    join public.staff_profiles p on p.user_id = r.user_id
    where r.user_id = (select auth.uid())
      and r.role = p_role
      and p.is_active
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_roles r
    join public.staff_profiles p on p.user_id = r.user_id
    where r.user_id = (select auth.uid())
      and p.is_active
  );
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('owner');
$$;

-- Owners can work in every branch; other staff only in assigned branches.
create or replace function public.in_branch(p_branch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner() or exists (
    select 1
    from public.staff_branches sb
    join public.staff_profiles p on p.user_id = sb.user_id
    where sb.user_id = (select auth.uid())
      and sb.branch_id = p_branch_id
      and p.is_active
  );
$$;

revoke execute on function public.has_role(public.staff_role) from public, anon;
revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_owner() from public, anon;
revoke execute on function public.in_branch(uuid) from public, anon;
grant execute on function public.has_role(public.staff_role) to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.in_branch(uuid) to authenticated;

-- Never leave the business without an owner.
create or replace function public.prevent_last_owner_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner' and not exists (
    select 1 from public.staff_roles
    where role = 'owner' and user_id <> old.user_id
  ) then
    raise exception 'Cannot remove the last owner';
  end if;
  return old;
end;
$$;

create trigger staff_roles_keep_owner before delete on public.staff_roles
  for each row execute function public.prevent_last_owner_removal();

-- ---------------------------------------------------------------------------
-- Settings (§11.4)
-- ---------------------------------------------------------------------------
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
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

-- Atomically returns the next value for (scope, key). Row lock on upsert prevents duplicates.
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

-- e.g. next_code('order', 'SH', 3) => 'SH-270210-042' (date in Asia/Manila).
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

-- Only other database functions (SECURITY DEFINER) issue numbers.
revoke execute on function public.next_counter(text, text) from public, anon, authenticated;
revoke execute on function public.next_code(text, text, integer, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Audit log (§13.2) — insert-only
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

-- Usage: create trigger ... execute function public.audit_trigger('<primary key column>');
-- Optional reason: select set_config('app.audit_reason', 'text', true) within the transaction.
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
  v_actor uuid := auth.uid();
  v_pk text := coalesce(tg_argv[0], 'id');
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;

  -- Skip no-op updates (ignoring updated_at).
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
create trigger settings_audit after insert or update or delete on public.settings
  for each row execute function public.audit_trigger('key');

-- ---------------------------------------------------------------------------
-- New auth users get a staff profile (no roles = no access until the owner assigns roles).
-- The first user matching settings.bootstrap_owner_email becomes Owner of all branches.
-- ---------------------------------------------------------------------------
create or replace function public.bootstrap_owner_if_needed(p_user_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_email text;
  v_main uuid;
begin
  select lower(value #>> '{}') into v_owner_email from public.settings where key = 'bootstrap_owner_email';

  if v_owner_email is null or lower(p_email) <> v_owner_email then
    return;
  end if;
  if exists (select 1 from public.staff_roles where role = 'owner') then
    return;
  end if;

  select id into v_main from public.branches where code = 'MAIN';

  insert into public.staff_roles (user_id, role) values (p_user_id, 'owner') on conflict do nothing;
  if v_main is not null then
    insert into public.staff_branches (user_id, branch_id) values (p_user_id, v_main) on conflict do nothing;
    update public.staff_profiles set default_branch_id = v_main where user_id = p_user_id;
  end if;
end;
$$;

revoke execute on function public.bootstrap_owner_if_needed(uuid, text) from public, anon, authenticated;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.staff_profiles (user_id, full_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (user_id) do nothing;

  perform public.bootstrap_owner_if_needed(new.id, coalesce(new.email, ''));
  return new;
end;
$$;

revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.branches enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.staff_roles enable row level security;
alter table public.staff_branches enable row level security;
alter table public.settings enable row level security;
alter table public.counters enable row level security;
alter table public.audit_log enable row level security;

revoke all on public.branches, public.staff_profiles, public.staff_roles, public.staff_branches,
  public.settings, public.counters, public.audit_log from anon;
grant select, insert, update, delete on public.branches, public.staff_profiles, public.staff_roles,
  public.staff_branches, public.settings to authenticated;
grant select on public.audit_log to authenticated;
revoke all on public.counters from authenticated;

-- branches: all staff read; owner manages
create policy branches_select on public.branches for select to authenticated
  using ((select public.is_staff()));
create policy branches_insert on public.branches for insert to authenticated
  with check ((select public.is_owner()));
create policy branches_update on public.branches for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy branches_delete on public.branches for delete to authenticated
  using ((select public.is_owner()));

-- staff_profiles: staff read all profiles (names for hand-offs); own row always readable; owner manages
create policy staff_profiles_select on public.staff_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));
create policy staff_profiles_insert on public.staff_profiles for insert to authenticated
  with check ((select public.is_owner()));
create policy staff_profiles_update on public.staff_profiles for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy staff_profiles_delete on public.staff_profiles for delete to authenticated
  using ((select public.is_owner()));

-- staff_roles: own roles readable; owner reads & manages all
create policy staff_roles_select on public.staff_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_owner()));
create policy staff_roles_insert on public.staff_roles for insert to authenticated
  with check ((select public.is_owner()));
create policy staff_roles_delete on public.staff_roles for delete to authenticated
  using ((select public.is_owner()));

-- staff_branches: own assignments readable; owner reads & manages all
create policy staff_branches_select on public.staff_branches for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_owner()));
create policy staff_branches_insert on public.staff_branches for insert to authenticated
  with check ((select public.is_owner()));
create policy staff_branches_delete on public.staff_branches for delete to authenticated
  using ((select public.is_owner()));

-- settings: staff read; owner manages
create policy settings_select on public.settings for select to authenticated
  using ((select public.is_staff()));
create policy settings_insert on public.settings for insert to authenticated
  with check ((select public.is_owner()));
create policy settings_update on public.settings for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

-- audit_log: owner reads; nobody writes directly (triggers only)
create policy audit_log_select on public.audit_log for select to authenticated
  using ((select public.is_owner()));

-- counters: no policies (internal only)

-- ---------------------------------------------------------------------------
-- Seed: main branch (§5, Appendix A.4)
-- ---------------------------------------------------------------------------
insert into public.branches (code, name, address, accepts_online_pickup)
values ('MAIN', 'Shoppinher Main', 'Roxas City, Capiz', true)
on conflict (code) do nothing;
