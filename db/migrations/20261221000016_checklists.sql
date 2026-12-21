-- MVP-3 step 16 (D-60): daily checklists (FR-STF-03..06, DESIGN §7.12, §11.2).
--
-- Tables: checklist_templates, checklist_items, checklist_runs,
--         checklist_run_items.
-- Functions: checklist_auto_rule_state, checklist_recalc_run,
--            sync_checklist_run, ensure_checklist_runs,
--            toggle_checklist_run_item.
-- Seeds Appendix A.5 templates for cashier, florist and owner.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  role text not null check (role in ('owner', 'cashier', 'florist')),
  branch_id uuid references public.branches(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index checklist_templates_role_branch_idx
  on public.checklist_templates (role, branch_id, is_active);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checklist_templates(id) on delete cascade,
  section text not null check (section in ('opening', 'during', 'closing')),
  title text not null check (btrim(title) <> ''),
  help_text text,
  link_path text,
  auto_rule text check (auto_rule is null or auto_rule in (
    'cash_session_opened',
    'cash_session_closed',
    'no_pending_verifications',
    'todays_tags_printed',
    'riders_paid_today',
    'no_unacknowledged_advances',
    'wastage_logged_today'
  )),
  photo_required boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index checklist_items_template_sort_idx
  on public.checklist_items (template_id, section, sort_order, title);

create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  run_date date not null,
  branch_id uuid not null references public.branches(id) on delete restrict,
  user_id uuid not null references public.staff_profiles(user_id) on delete restrict,
  template_id uuid not null references public.checklist_templates(id) on delete restrict,
  completed_pct numeric(5,2) not null default 0 check (completed_pct >= 0 and completed_pct <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  unique (run_date, branch_id, user_id, template_id)
);

create index checklist_runs_date_branch_idx on public.checklist_runs (run_date, branch_id);
create index checklist_runs_user_date_idx on public.checklist_runs (user_id, run_date desc);

create table public.checklist_run_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.checklist_runs(id) on delete restrict,
  item_id uuid not null references public.checklist_items(id) on delete restrict,
  checked_at timestamptz,
  checked_by uuid references public.staff_profiles(user_id) on delete set null,
  auto_checked boolean not null default false,
  note text,
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, item_id)
);

create index checklist_run_items_run_idx on public.checklist_run_items (run_id);
create index checklist_run_items_item_idx on public.checklist_run_items (item_id);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

create or replace function public.checklist_auto_rule_state(
  p_rule text,
  p_branch_id uuid,
  p_run_date date,
  p_user_id uuid
) returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_day_start timestamptz := (p_run_date::timestamp at time zone 'Asia/Manila');
  v_day_end timestamptz := ((p_run_date + 1)::timestamp at time zone 'Asia/Manila');
  v_ok boolean := false;
begin
  if p_rule = 'cash_session_opened' then
    select exists (
      select 1 from public.cash_sessions cs
       where cs.branch_id = p_branch_id
         and cs.opened_at >= v_day_start and cs.opened_at < v_day_end
    ) into v_ok;
  elsif p_rule = 'cash_session_closed' then
    select exists (
      select 1 from public.cash_sessions cs
       where cs.branch_id = p_branch_id
         and cs.status = 'closed'
         and cs.closed_at >= v_day_start and cs.closed_at < v_day_end
    ) and not exists (
      select 1 from public.cash_sessions cs
       where cs.branch_id = p_branch_id and cs.status = 'open'
    ) into v_ok;
  elsif p_rule = 'no_pending_verifications' then
    select not exists (
      select 1 from public.payments p
       where p.branch_id = p_branch_id and p.status = 'submitted'
    ) and not exists (
      select 1 from public.rider_remittances rr
       where rr.branch_id = p_branch_id and rr.status = 'submitted'
    ) into v_ok;
  elsif p_rule = 'todays_tags_printed' then
    select exists (
      select 1 from public.print_log pl
       where pl.branch_id = p_branch_id
         and pl.document = 'tag'
         and pl.created_at >= v_day_start and pl.created_at < v_day_end
    ) into v_ok;
  elsif p_rule = 'riders_paid_today' then
    select exists (
      select 1 from public.rider_payouts rp
       where rp.branch_id = p_branch_id
         and rp.paid_at >= v_day_start and rp.paid_at < v_day_end
    ) into v_ok;
  elsif p_rule = 'no_unacknowledged_advances' then
    select not exists (
      select 1 from public.cash_advances ca
       where ca.branch_id = p_branch_id
         and ca.status = 'recorded'
         and ca.reverses_id is null
    ) into v_ok;
  elsif p_rule = 'wastage_logged_today' then
    select exists (
      select 1 from public.material_movements mm
       where mm.branch_id = p_branch_id
         and mm.type = 'wastage'
         and mm.occurred_at >= v_day_start and mm.occurred_at < v_day_end
    ) into v_ok;
  end if;
  return coalesce(v_ok, false);
end;
$$;

create or replace function public.checklist_recalc_run(p_run_id uuid)
returns public.checklist_runs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_checked integer;
  v_pct numeric(5,2);
  v_run public.checklist_runs%rowtype;
begin
  select count(*), count(*) filter (where ri.checked_at is not null)
    into v_total, v_checked
    from public.checklist_run_items ri
   where ri.run_id = p_run_id;
  v_pct := case
    when v_total = 0 then 0
    else round((v_checked::numeric * 100.0) / v_total, 2)
  end;
  update public.checklist_runs
     set completed_pct = v_pct
   where id = p_run_id
   returning * into v_run;
  if not found then
    raise exception 'Checklist run not found';
  end if;
  return v_run;
end;
$$;

create or replace function public.sync_checklist_run(p_run_id uuid)
returns public.checklist_runs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run public.checklist_runs%rowtype;
  v_item record;
  v_state boolean;
begin
  select * into v_run from public.checklist_runs where id = p_run_id for update;
  if not found then
    raise exception 'Checklist run not found';
  end if;

  for v_item in
    select ri.id as run_item_id, i.auto_rule
      from public.checklist_run_items ri
      join public.checklist_items i on i.id = ri.item_id
     where ri.run_id = p_run_id
       and i.auto_rule is not null
  loop
    v_state := public.checklist_auto_rule_state(
      v_item.auto_rule, v_run.branch_id, v_run.run_date, v_run.user_id
    );
    if v_state then
      update public.checklist_run_items set
        checked_at = now(),
        checked_by = null,
        auto_checked = true
      where id = v_item.run_item_id
        and checked_at is null;
    else
      update public.checklist_run_items set
        checked_at = null,
        checked_by = null,
        auto_checked = false
      where id = v_item.run_item_id
        and auto_checked = true;
    end if;
  end loop;

  return public.checklist_recalc_run(p_run_id);
end;
$$;

create or replace function public.ensure_checklist_runs(
  p_branch_id uuid,
  p_user_id uuid,
  p_run_date date
) returns setof public.checklist_runs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run record;
begin
  if not exists (
    select 1 from public.staff_profiles where user_id = p_user_id and is_active
  ) then
    raise exception 'Staff member not found or inactive';
  end if;
  if not exists (
    select 1 from public.branches where id = p_branch_id and is_active
  ) then
    raise exception 'Branch not found or inactive';
  end if;

  insert into public.checklist_runs (
    run_date, branch_id, user_id, template_id, completed_pct, created_by
  )
  select p_run_date, p_branch_id, p_user_id, t.id, 0, p_user_id
    from public.checklist_templates t
   where t.is_active
     and t.role in (select sr.role from public.staff_roles sr where sr.user_id = p_user_id)
     and (t.branch_id is null or t.branch_id = p_branch_id)
  on conflict (run_date, branch_id, user_id, template_id) do nothing;

  insert into public.checklist_run_items (run_id, item_id)
  select r.id, i.id
    from public.checklist_runs r
    join public.checklist_items i on i.template_id = r.template_id
   where r.run_date = p_run_date
     and r.branch_id = p_branch_id
     and r.user_id = p_user_id
  on conflict (run_id, item_id) do nothing;

  for v_run in
    select r.id
      from public.checklist_runs r
     where r.run_date = p_run_date
       and r.branch_id = p_branch_id
       and r.user_id = p_user_id
  loop
    perform public.sync_checklist_run(v_run.id);
  end loop;

  return query
    select * from public.checklist_runs r
     where r.run_date = p_run_date
       and r.branch_id = p_branch_id
       and r.user_id = p_user_id
     order by r.created_at, r.id;
end;
$$;

create or replace function public.toggle_checklist_run_item(
  p_run_id uuid,
  p_item_id uuid,
  p_actor uuid,
  p_photo_path text default null,
  p_note text default null
) returns public.checklist_run_items
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run public.checklist_runs%rowtype;
  v_item public.checklist_items%rowtype;
  v_ri public.checklist_run_items%rowtype;
  v_photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_run from public.checklist_runs where id = p_run_id for update;
  if not found then
    raise exception 'Checklist run not found';
  end if;
  if v_run.user_id is distinct from p_actor then
    raise exception 'You can only update your own checklist';
  end if;

  select * into v_ri from public.checklist_run_items
   where run_id = p_run_id and item_id = p_item_id
   for update;
  if not found then
    raise exception 'Checklist item not found in this run';
  end if;
  select * into v_item from public.checklist_items where id = p_item_id;
  if not found then
    raise exception 'Checklist item not found';
  end if;

  if v_ri.checked_at is null then
    if v_item.photo_required and v_photo is null then
      raise exception 'This checklist item requires a photo';
    end if;
    update public.checklist_run_items set
      checked_at = now(),
      checked_by = p_actor,
      auto_checked = false,
      note = v_note,
      photo_path = v_photo
    where id = v_ri.id
    returning * into v_ri;
  else
    if v_ri.auto_checked then
      raise exception 'This item is ticked automatically';
    end if;
    update public.checklist_run_items set
      checked_at = null,
      checked_by = null,
      auto_checked = false,
      note = null,
      photo_path = null
    where id = v_ri.id
    returning * into v_ri;
  end if;

  perform public.checklist_recalc_run(p_run_id);
  return v_ri;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create or replace function public.prevent_checklist_run_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception '% cannot be deleted', TG_TABLE_NAME;
end;
$$;

create trigger trg_checklist_templates_updated_at before update on public.checklist_templates
  for each row execute function public.set_updated_at();
create trigger trg_checklist_templates_audit after insert or update or delete on public.checklist_templates
  for each row execute function public.audit_trigger('id');

create trigger trg_checklist_items_updated_at before update on public.checklist_items
  for each row execute function public.set_updated_at();
create trigger trg_checklist_items_audit after insert or update or delete on public.checklist_items
  for each row execute function public.audit_trigger('id');

create trigger trg_checklist_runs_updated_at before update on public.checklist_runs
  for each row execute function public.set_updated_at();
create trigger trg_checklist_runs_audit after insert or update on public.checklist_runs
  for each row execute function public.audit_trigger('id');
create trigger trg_checklist_runs_no_delete before delete on public.checklist_runs
  for each row execute function public.prevent_checklist_run_delete();

create trigger trg_checklist_run_items_updated_at before update on public.checklist_run_items
  for each row execute function public.set_updated_at();
create trigger trg_checklist_run_items_audit after insert or update on public.checklist_run_items
  for each row execute function public.audit_trigger('id');
create trigger trg_checklist_run_items_no_delete before delete on public.checklist_run_items
  for each row execute function public.prevent_checklist_run_delete();

-- ---------------------------------------------------------------------------
-- Seeds: Appendix A.5 checklist templates
-- ---------------------------------------------------------------------------

with t as (
  insert into public.checklist_templates (name, role, branch_id, is_active)
  values ('Cashier / Store Staff Daily Checklist', 'cashier', null, true)
  returning id
)
insert into public.checklist_items (
  template_id, section, title, help_text, link_path, auto_rule, photo_required, sort_order
)
select t.id, v.section, v.title, v.help_text, v.link_path, v.auto_rule, v.photo_required, v.sort_order
from t cross join (values
  ('opening', 'Open the cash drawer and count the starting cash', 'Count the physical cash before taking any cash payment.', '/staff/cash/drawer', 'cash_session_opened', false, 1),
  ('opening', 'Print tags for today''s orders', 'Print order tags for confirmed orders scheduled today.', '/staff/orders', 'todays_tags_printed', false, 2),
  ('opening', 'Check payments waiting for verification', 'Verify customer payment proofs and rider remittances.', '/staff/payments', 'no_pending_verifications', false, 3),
  ('during', 'Verify new payments (every hour)', 'Check the payments queue regularly during the day.', '/staff/payments', null, false, 4),
  ('during', 'Record expenses right away', 'Log quick expenses while receipts are fresh.', '/staff/cash/expense', null, false, 5),
  ('during', 'Update order status when orders leave the shop', 'Mark orders Ready, out for delivery, or completed.', '/staff/orders', null, false, 6),
  ('closing', 'Pay riders / collect claim stubs', 'Pay rider fees for delivered orders and keep paid stubs.', '/staff/payouts', 'riders_paid_today', false, 7),
  ('closing', 'Make sure all cash advances are acknowledged', 'Follow up on any cash entry waiting for acknowledgement.', '/staff/cash/advance', 'no_unacknowledged_advances', false, 8),
  ('closing', 'Count cash and close the drawer', 'Count the physical cash and close the drawer with a variance note if needed.', '/staff/cash/drawer', 'cash_session_closed', false, 9),
  ('closing', 'Put fresh flowers in the cooler; lock up', 'Keep remaining stock cool and secure the shop.', null, null, false, 10)
) as v(section, title, help_text, link_path, auto_rule, photo_required, sort_order);

with t as (
  insert into public.checklist_templates (name, role, branch_id, is_active)
  values ('Florist Daily Checklist', 'florist', null, true)
  returning id
)
insert into public.checklist_items (
  template_id, section, title, help_text, link_path, auto_rule, photo_required, sort_order
)
select t.id, v.section, v.title, v.help_text, v.link_path, v.auto_rule, v.photo_required, v.sort_order
from t cross join (values
  ('opening', 'Check today''s production list by batch color', 'Review confirmed orders for today grouped by batch.', '/staff/production', null, false, 1),
  ('opening', 'Check flowers for wilting; log wastage', 'Log any spoiled or wilted materials as wastage.', null, 'wastage_logged_today', false, 2),
  ('during', 'Mark orders Ready as soon as they''re done', 'Update production status so staff can tag and dispatch orders.', '/staff/production', null, false, 3),
  ('during', 'Make display bouquets and stick QR labels', 'Produce display pieces and print unit QR labels.', '/staff/display', null, false, 4),
  ('closing', 'Check tomorrow''s production & materials forecast', 'Review upcoming orders and stock needs for tomorrow.', '/staff/production', null, false, 5),
  ('closing', 'Clean the workstation (photo)', 'Attach a photo of the cleaned workstation before leaving.', null, null, true, 6)
) as v(section, title, help_text, link_path, auto_rule, photo_required, sort_order);

with t as (
  insert into public.checklist_templates (name, role, branch_id, is_active)
  values ('Owner Daily Checklist', 'owner', null, true)
  returning id
)
insert into public.checklist_items (
  template_id, section, title, help_text, link_path, auto_rule, photo_required, sort_order
)
select t.id, v.section, v.title, v.help_text, v.link_path, v.auto_rule, v.photo_required, v.sort_order
from t cross join (values
  ('closing', 'Review cash session reports & variances', 'Check expected vs counted cash and any variance notes.', '/staff/cash/history', null, false, 1),
  ('closing', 'Acknowledge your cash withdrawals', 'Acknowledge or dispute any cash entries where you are the counter-party.', '/staff/cash/my-advances', 'no_unacknowledged_advances', false, 2),
  ('closing', 'Review gate overrides & checklist board', 'Check today''s staff checklist completion and any override reasons.', '/admin/checklists/board', null, false, 3)
) as v(section, title, help_text, link_path, auto_rule, photo_required, sort_order);
