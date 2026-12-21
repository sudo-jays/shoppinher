-- D-55 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000013_d55_delivery_fee.sql
--
-- Covers staff_approve_rider_fee:
--   1. pending customer fee + rider request -> approved amount becomes customer fee,
--      delivery_fee_status = 'set', totals recalculated, refund_due raised when
--      already paid above the new total, delivery_fee_set event logged;
--   2. existing customer fee stays unchanged on rider-fee approval (rider fee is
--      shop cost), total unchanged, no extra delivery_fee_set event.

begin;

do $$
declare
  v_branch uuid;
  v_actor uuid;
  v_method uuid;
  v_rider uuid;
  v_order_id uuid;
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
  v_order_no text;
  v_payment_no text;
  v_event_count integer;
  v_total_before numeric(12,2);
begin
  select id into v_branch from public.branches order by created_at limit 1;
  if v_branch is null then raise exception 'D55 TEST: no branch found'; end if;
  select user_id into v_actor from public.staff_profiles order by created_at limit 1;
  if v_actor is null then raise exception 'D55 TEST: no staff user found'; end if;
  select id into v_method from public.payment_methods where code = 'gcash' limit 1;
  if v_method is null then raise exception 'D55 TEST: no gcash payment method found'; end if;

  insert into public.riders (full_name, mobile, plate_no, default_fee, created_by)
  values ('D55 Test Rider', '09170000055', 'D55-5555', 60, v_actor)
  returning id into v_rider;

  -- Case 1: pending customer fee, subtotal 100, already paid 200 -> refund_due.
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'ready', 'unpaid', 'delivery',
    (now() at time zone 'Asia/Manila')::date, 100, 0, 0, 'pending',
    0, 0, public.generate_tracking_token(), now(), v_actor
  ) returning id into v_order_id;

  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order_id, 'D55 Test Item', 'Default', 'D55-TEST', 1,
    100, 100, 100, 0, v_actor
  );

  insert into public.deliveries (
    order_id, carrier_type, rider_id, status, rider_fee, rider_fee_status,
    rider_fee_proposed, rider_fee_note, created_by
  ) values (
    v_order_id, 'rider', v_rider, 'assigned', 0, 'change_requested',
    80, 'rider requested 80', v_actor
  );

  perform public.recalc_order_totals(v_order_id);

  select public.next_code('PY', null, 'PY', 4) into v_payment_no;
  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, paid_at,
    status, verified_by, verified_at, created_by
  ) values (
    v_payment_no, v_order_id, v_branch, v_method, 'payment', 200, now(),
    'verified', v_actor, now(), v_actor
  );
  perform public.recalc_order_totals(v_order_id);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.total <> 100 then
    raise exception 'D55 TEST: expected pending-fee total 100, got %', v_order.total;
  end if;

  perform public.staff_approve_rider_fee(v_order_id, v_actor);

  select * into v_order from public.orders where id = v_order_id;
  select * into v_delivery from public.deliveries where order_id = v_order_id;
  if v_delivery.rider_fee <> 80 or v_delivery.rider_fee_status <> 'accepted' then
    raise exception 'D55 TEST: rider fee not accepted (%, %)',
      v_delivery.rider_fee, v_delivery.rider_fee_status;
  end if;
  if v_order.delivery_fee <> 80 or v_order.delivery_fee_status <> 'set' then
    raise exception 'D55 TEST: pending customer fee not promoted (%, %)',
      v_order.delivery_fee, v_order.delivery_fee_status;
  end if;
  if v_order.total <> 180 then
    raise exception 'D55 TEST: expected recalculated total 180, got %', v_order.total;
  end if;
  if v_order.amount_paid <> 200 or v_order.balance <> -20 then
    raise exception 'D55 TEST: expected paid 200 balance -20, got % / %',
      v_order.amount_paid, v_order.balance;
  end if;
  if not v_order.refund_due then
    raise exception 'D55 TEST: refund_due was not raised on overpaid order';
  end if;
  select count(*) into v_event_count from public.order_events
   where order_id = v_order_id and type = 'delivery_fee_set'
     and to_value = '80.00' and note ilike '%approved rider fee%';
  if v_event_count <> 1 then
    raise exception 'D55 TEST: expected 1 delivery_fee_set event, got %', v_event_count;
  end if;

  -- Case 2: existing customer fee set -> approval changes only rider fee.
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'ready', 'unpaid', 'delivery',
    (now() at time zone 'Asia/Manila')::date, 100, 0, 150, 'set',
    0, 0, public.generate_tracking_token(), now(), v_actor
  ) returning id into v_order_id;

  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order_id, 'D55 Test Item', 'Default', 'D55-TEST', 1,
    100, 100, 100, 0, v_actor
  );

  insert into public.deliveries (
    order_id, carrier_type, rider_id, status, rider_fee, rider_fee_status,
    rider_fee_proposed, created_by
  ) values (
    v_order_id, 'rider', v_rider, 'assigned', 0, 'change_requested', 80, v_actor
  );

  perform public.recalc_order_totals(v_order_id);
  select total into v_total_before from public.orders where id = v_order_id;
  if v_total_before <> 250 then
    raise exception 'D55 TEST: expected set-fee total 250, got %', v_total_before;
  end if;

  perform public.staff_approve_rider_fee(v_order_id, v_actor);

  select * into v_order from public.orders where id = v_order_id;
  select * into v_delivery from public.deliveries where order_id = v_order_id;
  if v_order.delivery_fee <> 150 or v_order.delivery_fee_status <> 'set' then
    raise exception 'D55 TEST: existing customer fee was modified (%, %)',
      v_order.delivery_fee, v_order.delivery_fee_status;
  end if;
  if v_order.total <> 250 then
    raise exception 'D55 TEST: total changed on existing fee (got %)', v_order.total;
  end if;
  if v_delivery.rider_fee <> 80 or v_delivery.rider_fee_status <> 'accepted' then
    raise exception 'D55 TEST: rider fee not accepted in case 2 (%, %)',
      v_delivery.rider_fee, v_delivery.rider_fee_status;
  end if;
  select count(*) into v_event_count from public.order_events
   where order_id = v_order_id and type = 'delivery_fee_set';
  if v_event_count <> 0 then
    raise exception 'D55 TEST: unexpected delivery_fee_set event in case 2';
  end if;

  raise notice 'D-55 DELIVERY FEE SQL CHECKS PASSED';
end
$$;

rollback;
