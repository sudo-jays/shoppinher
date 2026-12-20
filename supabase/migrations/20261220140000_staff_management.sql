-- FR-SET-03: owner-only staff management (docs/DESIGN.md §4, §7.15, §11.2)
-- Adds database guards for the last active owner and an atomic staff access update RPC.

-- ---------------------------------------------------------------------------
-- Last active owner guards
-- ---------------------------------------------------------------------------

-- Replace the Phase 0 owner-role guard so it only counts active owner profiles.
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

drop trigger if exists staff_profiles_keep_owner on public.staff_profiles;
create trigger staff_profiles_keep_owner
  before update or delete on public.staff_profiles
  for each row execute function public.prevent_last_owner_deactivation();

-- ---------------------------------------------------------------------------
-- Atomic staff access update (profile, roles, branches)
-- Mirrors src/lib/domain/staff.ts validateStaffAccess().
-- ---------------------------------------------------------------------------
create or replace function public.set_staff_access(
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
  if not public.is_owner() then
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
  select p_user_id, r, auth.uid()
  from unnest(v_roles) as r
  on conflict (user_id, role) do nothing;

  delete from public.staff_branches
  where user_id = p_user_id
    and branch_id <> all(v_branch_ids);
  insert into public.staff_branches (user_id, branch_id, created_by)
  select p_user_id, b, auth.uid()
  from unnest(v_branch_ids) as b
  on conflict (user_id, branch_id) do nothing;
end;
$$;

revoke execute on function public.set_staff_access(
  uuid, text, text, public.staff_role[], uuid[], boolean
) from public, anon;
grant execute on function public.set_staff_access(
  uuid, text, text, public.staff_role[], uuid[], boolean
) to authenticated;
