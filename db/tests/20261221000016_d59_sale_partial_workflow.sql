-- D-59 SQL workflow checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000016_d59_sale_partial_workflow.sql
--
-- Verifies downstream gates with partial/zero-payment pickup & delivery orders:
--   1. pickup with partial payment -> partially_paid/balance; Ready -> Complete
--      stays hard-blocked until balance is 0 (even with override);
--   2. delivery with partial payment -> recalc keeps delivery.cod_amount equal
--      to the remaining balance; dispatch sets out_for_delivery + COD snapshot.

begin;

do $$
declare
  v_branch uuid;
  v_cashier uuid;
  v_gcash uuid;
  v_order_id uuid;
  v_order public.orders%rowtype;
  v_delivery_order uuid;
  v_delivery public.deliveries%rowtype;
  v_rider uuid;
  v_order_no text;
  v_tracking text;
begin
  insert into public.branches (code, name, is_active)
  values ('D59T', 'D59 Test Branch', true)
  returning id into v_branch;

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d59-cashier@test.local', 'D59 Test Cashier', true)
  returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  select id into v_gcash from public.payment_methods where code = 'gcash';
  if v_branch is null or v_cashier is null or v_gcash is null then
    raise exception 'D59 TEST: could not create test fixtures';
  end if;

  -- 1. Pickup order total 500, partial verified payment 200 -> balance 300.
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  v_tracking := public.generate_tracking_token();
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'confirmed', 'unpaid', 'pickup',
    (now() at time zone 'Asia/Manila')::date, 500, 0, 0, 'not_applicable',
    0, 0, v_tracking, now(), v_cashier
  ) returning id into v_order_id;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order_id, 'D59 Pickup Test', 'Default', 'D59-PICK', 1,
    500, 500, 500, 0, v_cashier
  );
  perform public.recalc_order_totals(v_order_id);
  perform public.record_staff_payment(v_order_id, v_gcash, 'payment', 200, 'D59-REF-1', v_cashier);

  select * into v_order from public.orders where id = v_order_id;
  if v_order.payment_status <> 'partially_paid' or v_order.amount_paid <> 200
     or v_order.balance <> 300 then
    raise exception 'D59 TEST: pickup partial payment wrong (%, %, %)',
      v_order.payment_status, v_order.amount_paid, v_order.balance;
  end if;

  perform public.set_order_status(v_order_id, 'in_production', v_cashier, true, true, false);
  perform public.set_order_status(v_order_id, 'ready', v_cashier, true, true, false);

  begin
    perform public.set_order_status(v_order_id, 'completed', v_cashier, true, true, false);
    raise exception 'D59 TEST: pickup completed while balance was unpaid';
  exception when others then
    if sqlerrm like 'D59 TEST:%' then raise; end if;
  end;
  begin
    perform public.set_order_status(
      v_order_id, 'completed', v_cashier, true, true, false, 'override test', true
    );
    raise exception 'D59 TEST: pickup balance guard was overridden';
  exception when others then
    if sqlerrm like 'D59 TEST:%' then raise; end if;
  end;

  perform public.record_staff_payment(v_order_id, v_gcash, 'payment', 300, 'D59-REF-2', v_cashier);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.payment_status <> 'paid' or v_order.balance <> 0 then
    raise exception 'D59 TEST: pickup balance payment wrong (%, %)',
      v_order.payment_status, v_order.balance;
  end if;
  perform public.set_order_status(v_order_id, 'completed', v_cashier, true, true, false);

  -- 2. Delivery order total 600 (500 item + 100 fee), zero payment then partial.
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  v_tracking := public.generate_tracking_token();
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'confirmed', 'unpaid', 'delivery',
    (now() at time zone 'Asia/Manila')::date, 500, 0, 100, 'set',
    0, 0, v_tracking, now(), v_cashier
  ) returning id into v_delivery_order;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_delivery_order, 'D59 Delivery Test', 'Default', 'D59-DEL', 1,
    500, 500, 500, 0, v_cashier
  );
  insert into public.deliveries (
    order_id, status, address_line, barangay, municipality, rider_fee, created_by
  ) values (
    v_delivery_order, 'pending', '123 Test St', 'Test Brgy', 'Roxas City', 0, v_cashier
  );
  perform public.recalc_order_totals(v_delivery_order);
  select * into v_order from public.orders where id = v_delivery_order;
  select * into v_delivery from public.deliveries where order_id = v_delivery_order;
  if v_order.payment_status <> 'unpaid' or v_order.balance <> 600
     or v_delivery.cod_amount <> 600 then
    raise exception 'D59 TEST: zero-payment delivery wrong (%, %, cod %)',
      v_order.payment_status, v_order.balance, v_delivery.cod_amount;
  end if;

  perform public.record_staff_payment(v_delivery_order, v_gcash, 'payment', 250, 'D59-REF-3', v_cashier);
  select * into v_order from public.orders where id = v_delivery_order;
  select * into v_delivery from public.deliveries where order_id = v_delivery_order;
  if v_order.payment_status <> 'partially_paid' or v_order.balance <> 350
     or v_delivery.cod_amount <> 350 then
    raise exception 'D59 TEST: partial delivery COD sync wrong (%, %, cod %)',
      v_order.payment_status, v_order.balance, v_delivery.cod_amount;
  end if;

  insert into public.riders (full_name, mobile, plate_no, default_fee, created_by)
  values ('D59 Test Rider', '09170000590', 'D59-5900', 60, v_cashier)
  returning id into v_rider;
  update public.deliveries set
    carrier_type = 'rider',
    rider_id = v_rider,
    control_no = public.next_code('DL', null, 'DL', 3),
    status = 'assigned'
  where order_id = v_delivery_order;

  perform public.set_order_status(v_delivery_order, 'in_production', v_cashier, true, true, false);
  perform public.set_order_status(v_delivery_order, 'ready', v_cashier, true, true, false);
  perform public.set_order_status(v_delivery_order, 'out_for_delivery', v_cashier, true, true, false);
  select * into v_order from public.orders where id = v_delivery_order;
  select * into v_delivery from public.deliveries where order_id = v_delivery_order;
  if v_order.status <> 'out_for_delivery' or v_delivery.status <> 'out_for_delivery'
     or v_delivery.cod_amount <> 350 then
    raise exception 'D59 TEST: dispatch COD snapshot wrong (%, %, cod %)',
      v_order.status, v_delivery.status, v_delivery.cod_amount;
  end if;

  raise notice 'D-59 SALE PARTIAL WORKFLOW SQL CHECKS PASSED';
end
$$;

rollback;
