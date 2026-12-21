-- D-58 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000015_d58_cash_guards.sql
--
-- Covers the cash-drawer guard loopholes closed by migration 0015:
--   1. verify_payment on a submitted Cash payment requires an open session;
--      with a session it links the session and writes a sale cash movement
--      (idempotent on re-verify);
--   2. verify_rider_remittance for Cash requires an open session and writes the
--      cash-in movement + session link when open;
--   3. pay_riders requires an open session and writes the cash-out movement.

begin;

do $$
declare
  v_branch uuid;
  v_cashier uuid;
  v_owner uuid;
  v_cash_method uuid;
  v_session public.cash_sessions%rowtype;
  v_order_no text;
  v_tracking text;
  v_order1 uuid;
  v_order2 uuid;
  v_order3 uuid;
  v_pay_no text;
  v_payment1 uuid;
  v_payment_count integer;
  v_rider_a uuid;
  v_rider_b uuid;
  v_control_a text;
  v_control_b text;
  v_delivery_a uuid;
  v_delivery_b uuid;
  v_rem_no text;
  v_remittance uuid;
  v_payout public.rider_payouts%rowtype;
  v_payout_no text;
  v_expected numeric(12,2);
  v_count integer;
  v_movement_count integer;
  v_payment2 uuid;
begin
  -- Branch with an assigned owner + cashier and no open session.
  select b.id into v_branch
    from public.branches b
   where b.is_active
     and not exists (
       select 1 from public.cash_sessions cs
        where cs.branch_id = b.id and cs.status = 'open'
     )
     and exists (
       select 1 from public.staff_profiles sp
         join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'cashier'
         join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = b.id
        where sp.is_active
     )
     and exists (
       select 1 from public.staff_profiles sp
         join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'owner'
         join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = b.id
        where sp.is_active
     )
   order by b.code
   limit 1;
  if v_branch is null then
    raise exception 'D58 TEST: no eligible branch with owner/cashier and no open session';
  end if;

  select sp.user_id into v_cashier
    from public.staff_profiles sp
    join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'cashier'
    join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = v_branch
   where sp.is_active
   order by sp.created_at
   limit 1;
  select sp.user_id into v_owner
    from public.staff_profiles sp
    join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'owner'
    join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = v_branch
   where sp.is_active
   order by sp.created_at
   limit 1;
  select id into v_cash_method from public.payment_methods where code = 'cash';
  if v_cashier is null or v_owner is null or v_cash_method is null then
    raise exception 'D58 TEST: missing cashier/owner/cash payment method';
  end if;

  -- Order 1: submitted Cash payment to verify (total 100).
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  v_tracking := 'd58-test-' || v_order_no;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'ready', 'unpaid', 'pickup',
    (now() at time zone 'Asia/Manila')::date, 100, 0, 0, 'set',
    0, 0, v_tracking, now(), v_cashier
  ) returning id into v_order1;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order1, 'D58 Test Item', 'Default', 'D58-TEST', 1,
    100, 100, 100, 0, v_cashier
  );
  perform public.recalc_order_totals(v_order1);

  select public.next_code('PY', null, 'PY', 4) into v_pay_no;
  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, paid_at,
    status, submitted_by_kind, submitted_by_user_id, created_by
  ) values (
    v_pay_no, v_order1, v_branch, v_cash_method, 'payment', 100, now(),
    'submitted', 'staff', v_cashier, v_cashier
  ) returning id into v_payment1;

  -- 1. verify_payment cash rejected without an open session.
  begin
    perform public.verify_payment(v_payment1, v_cashier);
    raise exception 'D58 TEST: cash payment verified without an open session';
  exception when others then
    if sqlerrm like 'D58 TEST:%' then raise; end if;
  end;
  if (select status from public.payments where id = v_payment1) <> 'submitted' then
    raise exception 'D58 TEST: rejected cash verification changed payment status';
  end if;

  -- 2. Rider payout fixture (delivered, accepted fee 60, no collected COD).
  insert into public.riders (full_name, mobile, plate_no, default_fee, created_by)
  values ('D58 Test Rider A', '09170000581', 'D58-5811', 60, v_cashier)
  returning id into v_rider_a;
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  v_tracking := 'd58-test-' || v_order_no;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'completed', 'unpaid', 'delivery',
    (now() at time zone 'Asia/Manila')::date, 100, 0, 0, 'set',
    0, 0, v_tracking, now(), v_cashier
  ) returning id into v_order2;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order2, 'D58 Test Delivery A', 'Default', 'D58-DELA', 1,
    100, 100, 100, 0, v_cashier
  );
  perform public.recalc_order_totals(v_order2);
  select public.next_code('DL', null, 'DL', 3) into v_control_a;
  insert into public.deliveries (
    order_id, control_no, carrier_type, rider_id, status, rider_fee,
    rider_fee_status, rider_pay_status, collected_amount, delivered_at, created_by
  ) values (
    v_order2, v_control_a, 'rider', v_rider_a, 'delivered', 60,
    'accepted', 'unpaid', 0, now(), v_cashier
  ) returning id into v_delivery_a;

  begin
    perform public.pay_riders(array[v_delivery_a], v_cashier, 'on_the_spot');
    raise exception 'D58 TEST: rider payout allowed without an open session';
  exception when others then
    if sqlerrm like 'D58 TEST:%' then raise; end if;
  end;
  if not exists (
    select 1 from public.deliveries where id = v_delivery_a and rider_pay_status = 'unpaid'
  ) then
    raise exception 'D58 TEST: rejected payout marked the delivery paid';
  end if;

  -- 3. Cash rider remittance fixture (delivered COD 50, submitted remittance).
  insert into public.riders (full_name, mobile, plate_no, default_fee, created_by)
  values ('D58 Test Rider B', '09170000582', 'D58-5822', 60, v_cashier)
  returning id into v_rider_b;
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  v_tracking := 'd58-test-' || v_order_no;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'completed', 'unpaid', 'delivery',
    (now() at time zone 'Asia/Manila')::date, 50, 0, 0, 'set',
    0, 0, v_tracking, now(), v_cashier
  ) returning id into v_order3;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order3, 'D58 Test Delivery B', 'Default', 'D58-DELB', 1,
    50, 50, 50, 0, v_cashier
  );
  perform public.recalc_order_totals(v_order3);
  select public.next_code('DL', null, 'DL', 3) into v_control_b;
  insert into public.deliveries (
    order_id, control_no, carrier_type, rider_id, status, rider_fee,
    rider_fee_status, rider_pay_status, collected_amount, delivered_at, created_by
  ) values (
    v_order3, v_control_b, 'rider', v_rider_b, 'delivered', 0,
    'accepted', 'unpaid', 50, now(), v_cashier
  ) returning id into v_delivery_b;

  select public.next_code('RM', null, 'RM', 3) into v_rem_no;
  insert into public.rider_remittances (
    remittance_no, rider_id, branch_id, method_id, recipient_staff_id,
    amount, status, submitted_at, created_by
  ) values (
    v_rem_no, v_rider_b, v_branch, v_cash_method, v_cashier,
    50, 'submitted', now(), v_cashier
  ) returning id into v_remittance;
  insert into public.rider_remittance_items (remittance_id, delivery_id, amount)
  values (v_remittance, v_delivery_b, 50);

  begin
    perform public.verify_rider_remittance(v_remittance, v_cashier, false);
    raise exception 'D58 TEST: cash rider remittance verified without an open session';
  exception when others then
    if sqlerrm like 'D58 TEST:%' then raise; end if;
  end;
  if (select status from public.rider_remittances where id = v_remittance) <> 'submitted' then
    raise exception 'D58 TEST: rejected cash remittance changed status';
  end if;

  -- 4. Open session, then all three cash paths succeed and post movements.
  select * into v_session
    from public.open_cash_session(v_branch, 100, v_cashier);

  select * into v_payment2 from public.verify_payment(v_payment1, v_cashier);
  if v_payment2.status <> 'verified' or v_payment2.cash_session_id is distinct from v_session.id then
    raise exception 'D58 TEST: verified cash payment did not link the session';
  end if;
  select count(*) into v_movement_count from public.cash_movements
   where ref_type = 'payment' and ref_id = v_payment1
     and session_id = v_session.id and type = 'sale' and amount = 100;
  if v_movement_count <> 1 then
    raise exception 'D58 TEST: expected 1 cash movement for verified cash payment, got %', v_movement_count;
  end if;
  -- Idempotent re-verify must not double-post.
  perform public.verify_payment(v_payment1, v_cashier);
  select count(*) into v_movement_count from public.cash_movements
   where ref_type = 'payment' and ref_id = v_payment1;
  if v_movement_count <> 1 then
    raise exception 'D58 TEST: re-verifying cash payment double-posted movement';
  end if;

  perform public.verify_rider_remittance(v_remittance, v_cashier, false);
  if (select status from public.rider_remittances where id = v_remittance) <> 'verified'
     or (select cash_session_id from public.rider_remittances where id = v_remittance) is distinct from v_session.id then
    raise exception 'D58 TEST: verified cash remittance did not link the session';
  end if;
  select count(*) into v_movement_count from public.cash_movements
   where ref_type = 'payment' and session_id = v_session.id
     and type = 'sale' and amount = 50
     and ref_id in (
       select id from public.payments
        where rider_remittance_id = v_remittance and status = 'verified'
     );
  if v_movement_count <> 1 then
    raise exception 'D58 TEST: expected 1 cash movement for verified remittance, got %', v_movement_count;
  end if;

  select * into v_payout
    from public.pay_riders(array[v_delivery_a], v_cashier, 'on_the_spot');
  if v_payout.total <> 60 or v_payout.cash_session_id is distinct from v_session.id then
    raise exception 'D58 TEST: rider payout total/session wrong (%, %)',
      v_payout.total, v_payout.cash_session_id;
  end if;
  if not exists (
    select 1 from public.deliveries where id = v_delivery_a and rider_pay_status = 'paid'
  ) then
    raise exception 'D58 TEST: paid delivery not marked paid';
  end if;
  select count(*) into v_movement_count from public.cash_movements
   where ref_type = 'rider_payout' and ref_id = v_payout.id
     and session_id = v_session.id and type = 'rider_payout' and amount = -60;
  if v_movement_count <> 1 then
    raise exception 'D58 TEST: expected 1 rider payout movement, got %', v_movement_count;
  end if;

  -- Expected cash: 100 opening + 100 verified cash payment + 50 remittance - 60 payout = 190.
  select round(cs.opening_cash + coalesce(sum(cm.amount), 0), 2) into v_expected
    from public.cash_sessions cs
    left join public.cash_movements cm on cm.session_id = cs.id
   where cs.id = v_session.id
   group by cs.id, cs.opening_cash;
  if v_expected <> 190 then
    raise exception 'D58 TEST: expected session cash 190, got %', v_expected;
  end if;

  raise notice 'D-58 CASH GUARD SQL CHECKS PASSED';
end
$$;

rollback;
