-- D-60 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000016_d60_checklists.sql
--
-- Covers checklist runs/counts, idempotent generation, auto-check rules
-- (cash sessions, pending verification, unacknowledged advances), manual
-- toggle + ownership, photo-required items, auto untick, delete guard.

begin;

do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_cashier uuid;
  v_florist uuid;
  v_multi uuid;
  v_date date := (now() at time zone 'Asia/Manila')::date;
  v_session public.cash_sessions%rowtype;
  v_cashier_run uuid;
  v_florist_run uuid;
  v_cashier_template uuid;
  v_florist_template uuid;
  v_manual_item uuid;
  v_photo_item uuid;
  v_ri public.checklist_run_items%rowtype;
  v_pct numeric(5,2);
  v_count integer;
  v_order_id uuid;
  v_order_no text;
  v_gcash uuid;
  v_advance public.cash_advances%rowtype;
  v_rider uuid;
  v_rp_no text;
  v_material uuid;
begin
  insert into public.branches (code, name, is_active)
  values ('D60T', 'D60 Test Branch', true)
  returning id into v_branch;

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d60-owner@test.local', 'D60 Test Owner', true)
  returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d60-cashier@test.local', 'D60 Test Cashier', true)
  returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d60-florist@test.local', 'D60 Test Florist', true)
  returning user_id into v_florist;
  insert into public.staff_roles (user_id, role) values (v_florist, 'florist');
  insert into public.staff_branches (user_id, branch_id) values (v_florist, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d60-multi@test.local', 'D60 Test Multi-role', true)
  returning user_id into v_multi;
  insert into public.staff_roles (user_id, role) values (v_multi, 'cashier'), (v_multi, 'florist');
  insert into public.staff_branches (user_id, branch_id) values (v_multi, v_branch);

  select id into v_gcash from public.payment_methods where code = 'gcash';

  select id into v_cashier_template
    from public.checklist_templates where role = 'cashier' and branch_id is null limit 1;
  select id into v_florist_template
    from public.checklist_templates where role = 'florist' and branch_id is null limit 1;
  if v_cashier_template is null or v_florist_template is null then
    raise exception 'D60 TEST: seeded checklist templates missing';
  end if;

  select i.id into v_manual_item
    from public.checklist_items i
   where i.template_id = v_cashier_template
     and i.auto_rule is null and i.photo_required = false
   order by i.sort_order limit 1;
  select i.id into v_photo_item
    from public.checklist_items i
   where i.template_id = v_florist_template and i.photo_required
   order by i.sort_order limit 1;

  -- 0. Multi-role staff (cashier + florist) gets one run per matching template,
  --    combined progress across all 16 items (2 initial auto ticks = 12.5%).
  perform 1 from public.ensure_checklist_runs(v_branch, v_multi, v_date);
  select count(*) into v_count from public.checklist_runs
   where branch_id = v_branch and user_id = v_multi and run_date = v_date;
  if v_count <> 2 then
    raise exception 'D60 TEST: multi-role staff expected 2 runs, got %', v_count;
  end if;
  select count(*) into v_count
    from public.checklist_run_items ri
    join public.checklist_runs r on r.id = ri.run_id
   where r.branch_id = v_branch and r.user_id = v_multi and r.run_date = v_date;
  if v_count <> 16 then
    raise exception 'D60 TEST: multi-role staff expected 16 items, got %', v_count;
  end if;
  select round((count(*) filter (where ri.checked_at is not null)) * 100.0 / count(*), 2)
    into v_pct
    from public.checklist_run_items ri
    join public.checklist_runs r on r.id = ri.run_id
   where r.branch_id = v_branch and r.user_id = v_multi and r.run_date = v_date;
  if v_pct <> 12.5 then
    raise exception 'D60 TEST: multi-role combined progress expected 12.5%%, got %', v_pct;
  end if;

  -- 1. First ensure generates one cashier run + 10 items; 2 auto rules true
  --    initially (no pending verifications, no unacknowledged advances) = 20%.
  perform 1 from public.ensure_checklist_runs(v_branch, v_cashier, v_date);
  select count(*) into v_count from public.checklist_runs
   where branch_id = v_branch and user_id = v_cashier and run_date = v_date;
  if v_count <> 1 then raise exception 'D60 TEST: expected 1 cashier run, got %', v_count; end if;
  select id, completed_pct into v_cashier_run, v_pct
    from public.checklist_runs
   where branch_id = v_branch and user_id = v_cashier and run_date = v_date;
  select count(*) into v_count from public.checklist_run_items where run_id = v_cashier_run;
  if v_count <> 10 then raise exception 'D60 TEST: expected 10 cashier items, got %', v_count; end if;
  if v_pct <> 20 then raise exception 'D60 TEST: expected initial 20%%, got %', v_pct; end if;

  -- 2. Ensure is idempotent (no duplicate runs or items).
  perform 1 from public.ensure_checklist_runs(v_branch, v_cashier, v_date);
  select count(*) into v_count from public.checklist_runs
   where branch_id = v_branch and user_id = v_cashier and run_date = v_date;
  if v_count <> 1 then raise exception 'D60 TEST: ensure duplicated run'; end if;
  select count(*) into v_count from public.checklist_run_items where run_id = v_cashier_run;
  if v_count <> 10 then raise exception 'D60 TEST: ensure duplicated items'; end if;

  -- 3. Opening a cash drawer auto-ticks cash_session_opened -> 30%.
  select * into v_session from public.open_cash_session(v_branch, 100, v_cashier);
  perform public.sync_checklist_run(v_cashier_run);
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 30 then raise exception 'D60 TEST: expected 30%% after open, got %', v_pct; end if;
  if not exists (
    select 1 from public.checklist_run_items ri
    join public.checklist_items i on i.id = ri.item_id
    where ri.run_id = v_cashier_run and i.auto_rule = 'cash_session_opened'
      and ri.auto_checked and ri.checked_at is not null
  ) then
    raise exception 'D60 TEST: cash_session_opened was not auto-ticked';
  end if;

  -- 4. Manual tick/untick; wrong actor blocked.
  select * into v_ri from public.toggle_checklist_run_item(
    v_cashier_run, v_manual_item, v_cashier, null, 'done'
  );
  if v_ri.checked_by is distinct from v_cashier or v_ri.auto_checked then
    raise exception 'D60 TEST: manual tick fields wrong';
  end if;
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 40 then raise exception 'D60 TEST: expected 40%% after manual tick, got %', v_pct; end if;
  begin
    perform public.toggle_checklist_run_item(v_cashier_run, v_manual_item, v_owner, null, null);
    raise exception 'D60 TEST: wrong actor toggled checklist item';
  exception when others then
    if sqlerrm like 'D60 TEST:%' then raise; end if;
  end;
  select * into v_ri from public.toggle_checklist_run_item(
    v_cashier_run, v_manual_item, v_cashier, null, null
  );
  if v_ri.checked_at is not null then raise exception 'D60 TEST: manual untick failed'; end if;
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 30 then raise exception 'D60 TEST: expected 30%% after untick, got %', v_pct; end if;

  -- 5. Florist photo-required item: missing photo rejected; with photo ticks.
  perform 1 from public.ensure_checklist_runs(v_branch, v_florist, v_date);
  select id into v_florist_run
    from public.checklist_runs
   where branch_id = v_branch and user_id = v_florist and run_date = v_date;
  begin
    perform public.toggle_checklist_run_item(v_florist_run, v_photo_item, v_florist, null, null);
    raise exception 'D60 TEST: photo-required item ticked without photo';
  exception when others then
    if sqlerrm like 'D60 TEST:%' then raise; end if;
  end;
  select * into v_ri from public.toggle_checklist_run_item(
    v_florist_run, v_photo_item, v_florist, 'checklists/d60-test.jpg', 'clean'
  );
  if v_ri.checked_at is null or v_ri.photo_path <> 'checklists/d60-test.jpg' then
    raise exception 'D60 TEST: photo item tick did not store photo';
  end if;
  select completed_pct into v_pct from public.checklist_runs where id = v_florist_run;
  if v_pct <> 16.67 then raise exception 'D60 TEST: expected florist 16.67%%, got %', v_pct; end if;
  perform public.toggle_checklist_run_item(v_florist_run, v_photo_item, v_florist, null, null);
  select completed_pct into v_pct from public.checklist_runs where id = v_florist_run;
  if v_pct <> 0 then raise exception 'D60 TEST: florist untick expected 0%%, got %', v_pct; end if;

  -- 6. Closing the session auto-ticks cash_session_closed (40%).
  select * into v_session
    from public.close_cash_session(v_session.id, 100, null, v_cashier);
  perform public.sync_checklist_run(v_cashier_run);
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 40 then raise exception 'D60 TEST: expected 40%% after close, got %', v_pct; end if;

  -- 7. Reopening makes cash_session_closed auto-untick (30%).
  select * into v_session from public.open_cash_session(v_branch, 50, v_cashier);
  perform public.sync_checklist_run(v_cashier_run);
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 30 then raise exception 'D60 TEST: expected 30%% after reopen, got %', v_pct; end if;
  if exists (
    select 1 from public.checklist_run_items ri
    join public.checklist_items i on i.id = ri.item_id
    where ri.run_id = v_cashier_run and i.auto_rule = 'cash_session_closed'
      and ri.checked_at is not null
  ) then
    raise exception 'D60 TEST: cash_session_closed stayed checked while drawer open';
  end if;

  -- 8. Submitted payment turns off no_pending_verifications (20%).
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'confirmed', 'unpaid', 'pickup',
    v_date, 100, 0, 0, 'not_applicable',
    0, 0, public.generate_tracking_token(), now(), v_cashier
  ) returning id into v_order_id;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order_id, 'D60 Test Item', 'Default', 'D60-TEST', 1,
    100, 100, 100, 0, v_cashier
  );
  perform public.recalc_order_totals(v_order_id);
  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, paid_at,
    status, submitted_by_kind, submitted_by_user_id, created_by
  ) values (
    public.next_code('PY', null, 'PY', 4), v_order_id, v_branch, v_gcash,
    'payment', 50, now(), 'submitted', 'staff', v_cashier, v_cashier
  );
  perform public.sync_checklist_run(v_cashier_run);
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 20 then raise exception 'D60 TEST: expected 20%% with pending payment, got %', v_pct; end if;

  -- 9. Unacknowledged cash advance turns off no_unacknowledged_advances (10%).
  select * into v_advance from public.record_cash_advance(
    'staff_advance', v_branch, 10, 'D60 test advance', v_florist, v_cashier
  );
  perform public.sync_checklist_run(v_cashier_run);
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 10 then raise exception 'D60 TEST: expected 10%% with pending advance, got %', v_pct; end if;

  -- 9b. Tags printed + rider payout auto-check their cashier rules (30%).
  insert into public.print_log (
    document, object_type, copies, is_reprint, printed_by, branch_id
  ) values ('tag', 'order', 1, false, v_cashier, v_branch);
  insert into public.riders (full_name, mobile, plate_no, default_fee, created_by)
  values ('D60 Test Rider', '09170000600', 'D60-6000', 60, v_cashier)
  returning id into v_rider;
  select public.next_code('RP', null, 'RP', 3) into v_rp_no;
  insert into public.rider_payouts (
    payout_no, rider_id, branch_id, mode, total, paid_at, paid_by, created_by
  ) values (
    v_rp_no, v_rider, v_branch, 'on_the_spot', 60, now(), v_cashier, v_cashier
  );
  perform public.sync_checklist_run(v_cashier_run);
  select completed_pct into v_pct from public.checklist_runs where id = v_cashier_run;
  if v_pct <> 30 then raise exception 'D60 TEST: expected 30%% with tags+rider payout, got %', v_pct; end if;
  if not exists (
    select 1 from public.checklist_run_items ri
    join public.checklist_items i on i.id = ri.item_id
    where ri.run_id = v_cashier_run and i.auto_rule = 'todays_tags_printed'
      and ri.auto_checked and ri.checked_at is not null
  ) then
    raise exception 'D60 TEST: todays_tags_printed was not auto-ticked';
  end if;
  if not exists (
    select 1 from public.checklist_run_items ri
    join public.checklist_items i on i.id = ri.item_id
    where ri.run_id = v_cashier_run and i.auto_rule = 'riders_paid_today'
      and ri.auto_checked and ri.checked_at is not null
  ) then
    raise exception 'D60 TEST: riders_paid_today was not auto-ticked';
  end if;

  -- 9c. Wastage logged today auto-ticks the florist rule (16.67%).
  select id into v_material from public.materials order by created_at limit 1;
  if v_material is null then raise exception 'D60 TEST: no material for wastage fixture'; end if;
  insert into public.material_movements (
    branch_id, material_id, type, qty, occurred_at, created_by
  ) values (v_branch, v_material, 'wastage', -1, now(), v_florist);
  perform public.sync_checklist_run(v_florist_run);
  select completed_pct into v_pct from public.checklist_runs where id = v_florist_run;
  if v_pct <> 16.67 then raise exception 'D60 TEST: expected florist 16.67%% with wastage, got %', v_pct; end if;

  -- 10. Checklist runs/items cannot be deleted.
  begin
    delete from public.checklist_runs where id = v_cashier_run;
    raise exception 'D60 TEST: checklist run delete was allowed';
  exception when others then
    if sqlerrm like 'D60 TEST:%' then raise; end if;
  end;
  begin
    delete from public.checklist_run_items where run_id = v_cashier_run;
    raise exception 'D60 TEST: checklist run item delete was allowed';
  exception when others then
    if sqlerrm like 'D60 TEST:%' then raise; end if;
  end;

  raise notice 'D-60 CHECKLIST SQL CHECKS PASSED';
end
$$;

rollback;
