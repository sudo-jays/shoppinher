-- D-71 workflow assertions (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261223000022_downpayment_rider_workflow.sql
--
-- Covers:
--   1. configurable minimum downpayment (default 500, capped at total) in
--      recalc_order_totals + place_online_order;
--   2. staff New Order awaiting_payment confirmation via payment trigger at min;
--   3. set_order_status confirmed gate applies to all sources with min payment;
--   4. rider claim blocked on unconfirmed order, pickup blocked without complete
--      delivery address, undo pickup reverses out_for_delivery -> ready with
--      guards after proof / delivery;
--   5. rider remittance customer_method_label separates customer cash from
--      shop remittance method (Maribank).

begin;

do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_cashier uuid;
  v_cat uuid;
  v_product uuid;
  v_variant uuid;
  v_slot uuid;
  v_gcash uuid;
  v_maribank uuid;
  v_rider uuid;
  v_order public.orders%rowtype;
  v_order_id uuid;
  v_delivery public.deliveries%rowtype;
  v_payload jsonb;
  v_date date := ((now() at time zone 'Asia/Manila')::date + 3);
  v_err text;
  v_payment public.payments%rowtype;
  v_rem public.rider_remittances%rowtype;
  v_delivery_id uuid;
  v_payment_no text;
begin
  select id into v_gcash from public.payment_methods where code = 'gcash';
  select id into v_maribank from public.payment_methods where code = 'maribank';
  select id into v_slot from public.time_slots where is_active order by sort_order limit 1;
  if v_gcash is null or v_maribank is null or v_slot is null then
    raise exception 'D71 TEST: missing payment/slot fixtures';
  end if;

  insert into public.branches (code, name, is_active, accepts_online_pickup)
  values ('D71T', 'D71 Test Branch', true, true) returning id into v_branch;
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d71-owner@test.local', 'D71 Owner', true) returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d71-cashier@test.local', 'D71 Cashier', true) returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('ZZ', 'D71 Test Cat', 'd71-test-cat', 99, true) returning id into v_cat;
  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos
  ) values (v_cat, 1, 'D71 Bouquet', 'd71-bouquet', 'active', true, true)
  returning id into v_product;
  insert into public.product_variants (product_id, variant_no, sku, name, price, is_active)
  values (v_product, 1, 'ZZ-0001-01', 'Standard', 1300, true) returning id into v_variant;

  -- 1. Configurable downpayment default 500, capped at total.
  if public.min_downpayment_amount() <> 500 then
    raise exception 'D71 TEST: default min downpayment is not 500 (%)', public.min_downpayment_amount();
  end if;
  if public.calculate_min_payment(1300) <> 500 or public.calculate_min_payment(400) <> 400 then
    raise exception 'D71 TEST: calculate_min_payment wrong (% / %)',
      public.calculate_min_payment(1300), public.calculate_min_payment(400);
  end if;
  update public.settings set value = '700'::jsonb where key = 'min_downpayment_amount';
  v_payload := jsonb_build_object(
    'branch_id', v_branch, 'fulfillment_type', 'pickup',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'Downpayment Test', 'buyer_email', 'd71-online@example.com',
    'buyer_mobile', '09170000711', 'email_verified', true,
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
  );
  v_order := public.place_online_order(v_payload);
  if v_order.min_payment_required <> 700 then
    raise exception 'D71 TEST: online order min expected 700, got %', v_order.min_payment_required;
  end if;
  update public.settings set value = '500'::jsonb where key = 'min_downpayment_amount';

  -- 2. Staff/new awaiting_payment order: partial 300 stays awaiting, reaching
  --    the 500 minimum confirms automatically with shelf code.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, subtotal, discount_total, delivery_fee,
    delivery_fee_status, other_charges, total, tracking_token, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'facebook', 'awaiting_payment', 'unpaid',
    'pickup', v_date, v_slot, 1300, 0, 0, 'not_applicable', 0, 0,
    public.generate_tracking_token(), v_cashier
  ) returning id into v_order_id;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (v_order_id, 'D71 New Order Item', 'Standard', 'ZZ-0001-01', 1, 1300, 1300, 1300, 0, v_cashier);
  perform public.recalc_order_totals(v_order_id);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.min_payment_required <> 500 or v_order.shelf_no is not null then
    raise exception 'D71 TEST: new awaiting order min/shelf wrong (% / %)',
      v_order.min_payment_required, v_order.shelf_no;
  end if;
  perform public.record_staff_payment(v_order_id, v_gcash, 'payment', 300, 'D71-1', v_cashier);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'awaiting_payment' or v_order.amount_paid <> 300 then
    raise exception 'D71 TEST: partial new order should stay awaiting (%, %)',
      v_order.status, v_order.amount_paid;
  end if;
  perform public.record_staff_payment(v_order_id, v_gcash, 'payment', 200, 'D71-2', v_cashier);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'confirmed' or v_order.confirmed_at is null or v_order.shelf_no is null then
    raise exception 'D71 TEST: reaching minimum did not confirm new order (%, %, %)',
      v_order.status, v_order.confirmed_at, v_order.shelf_no;
  end if;

  -- 3. Confirmation gate applies to all sources and is now a hard guard (no override).
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, subtotal, discount_total, delivery_fee,
    delivery_fee_status, other_charges, total, tracking_token, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'facebook', 'awaiting_payment', 'unpaid',
    'pickup', v_date, v_slot, 1300, 0, 0, 'not_applicable', 0, 0,
    public.generate_tracking_token(), v_cashier
  ) returning id into v_order_id;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (v_order_id, 'D71 Gate Item', 'Standard', 'ZZ-0001-01', 1, 1300, 1300, 1300, 0, v_cashier);
  perform public.recalc_order_totals(v_order_id);
  begin
    perform public.set_order_status(v_order_id, 'confirmed', v_owner, true, true, false);
    raise exception 'D71 TEST: unconfirmed new order bypassed min payment gate';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%Minimum downpayment%' then
      raise exception 'D71 TEST: unexpected gate error: %', v_err;
    end if;
  end;
  begin
    perform public.set_order_status(
      v_order_id, 'confirmed', v_owner, true, true, false, 'trying override below minimum', true
    );
    raise exception 'D71 TEST: override bypassed min payment hard guard';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%Minimum downpayment%' then
      raise exception 'D71 TEST: unexpected hard guard error: %', v_err;
    end if;
  end;
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'awaiting_payment' then
    raise exception 'D71 TEST: order should stay awaiting_payment without minimum (% )', v_order.status;
  end if;
  perform public.record_staff_payment(v_order_id, v_gcash, 'payment', 500, 'D71-MIN-OK', v_cashier);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'confirmed' or v_order.shelf_no is null then
    raise exception 'D71 TEST: min payment verification did not auto-confirm/shelf missing (% / %)',
      v_order.status, v_order.shelf_no;
  end if;

  -- 4. Rider pickup / undo guards.
  insert into public.riders (full_name, mobile, plate_no, default_fee, created_by)
  values ('D71 Rider', '09170000712', 'D71-712', 80, v_owner) returning id into v_rider;

  -- Delivery order with incomplete address, ready + accepted fee.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, subtotal, discount_total, delivery_fee,
    delivery_fee_status, other_charges, total, tracking_token, confirmed_at, ready_at,
    created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'website', 'ready', 'unpaid',
    'delivery', v_date, v_slot, 1300, 0, 100, 'set', 0, 1400,
    public.generate_tracking_token(), now(), now(), v_owner
  ) returning id into v_order_id;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (v_order_id, 'D71 Delivery Item', 'Standard', 'ZZ-0001-01', 1, 1300, 1300, 1300, 0, v_owner);
  insert into public.deliveries (
    order_id, status, address_line, barangay, municipality, carrier_type,
    rider_id, control_no, rider_fee, rider_fee_status, created_by
  ) values (
    v_order_id, 'assigned', null, 'Pueblo', 'Roxas City', 'rider', v_rider,
    public.next_code('DL', null, 'DL', 3), 80, 'accepted', v_owner
  );
  perform public.recalc_order_totals(v_order_id);

  begin
    perform public.rider_start_delivery(v_order_id, v_rider);
    raise exception 'D71 TEST: rider pickup allowed with incomplete address';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%address is incomplete%' then
      raise exception 'D71 TEST: unexpected address guard error: %', v_err;
    end if;
  end;

  update public.deliveries set address_line = '123 Test St' where order_id = v_order_id;
  perform public.rider_start_delivery(v_order_id, v_rider);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'out_for_delivery' then
    raise exception 'D71 TEST: rider pickup did not set out_for_delivery';
  end if;

  perform public.rider_undo_pickup(v_order_id, v_rider);
  select * into v_order from public.orders where id = v_order_id;
  select * into v_delivery from public.deliveries where order_id = v_order_id;
  if v_order.status <> 'ready' or v_delivery.status <> 'assigned'
     or v_delivery.dispatched_at is not null then
    raise exception 'D71 TEST: undo pickup did not restore ready/assigned (% / % / %)',
      v_order.status, v_delivery.status, v_delivery.dispatched_at;
  end if;
  if not exists (
    select 1 from public.order_events
     where order_id = v_order_id and type = 'status_changed'
       and from_value = 'out_for_delivery' and to_value = 'ready'
  ) then
    raise exception 'D71 TEST: undo pickup event missing';
  end if;

  -- Claim guard: unconfirmed delivery cannot be claimed by rider.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, subtotal, total, tracking_token, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'website', 'awaiting_payment', 'unpaid',
    'delivery', v_date, v_slot, 1300, 1300, public.generate_tracking_token(), null
  ) returning id into v_order_id;
  insert into public.deliveries (
    order_id, status, address_line, barangay, municipality, created_by
  ) values (v_order_id, 'pending', '123 Test St', 'Pueblo', 'Roxas City', v_owner);
  begin
    perform public.rider_claim_delivery(v_order_id, v_rider, true);
    raise exception 'D71 TEST: rider claimed an unconfirmed order';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%not confirmed yet%' then
      raise exception 'D71 TEST: unexpected claim guard error: %', v_err;
    end if;
  end;

  -- 5. Proof blocks undo; deliver + remit via Maribank -> customer label is cash.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, subtotal, discount_total, delivery_fee,
    delivery_fee_status, other_charges, total, tracking_token, confirmed_at, ready_at,
    created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'website', 'ready', 'unpaid',
    'delivery', v_date, v_slot, 300, 0, 0, 'set', 0, 300,
    public.generate_tracking_token(), now(), now(), v_owner
  ) returning id into v_order_id;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (v_order_id, 'D71 COD Item', 'Standard', 'ZZ-0001-01', 1, 300, 300, 300, 0, v_owner);
  insert into public.deliveries (
    order_id, status, address_line, barangay, municipality, carrier_type,
    rider_id, control_no, rider_fee, rider_fee_status, created_by
  ) values (
    v_order_id, 'assigned', '456 Test St', 'Pueblo', 'Roxas City', 'rider', v_rider,
    public.next_code('DL', null, 'DL', 3), 80, 'accepted', v_owner
  );
  perform public.recalc_order_totals(v_order_id);
  select id into v_delivery_id from public.deliveries where order_id = v_order_id;

  perform public.rider_start_delivery(v_order_id, v_rider);
  insert into public.attachments (owner_type, owner_id, path, kind, uploaded_by_rider_id)
  values ('delivery', v_delivery_id, 'test/proof.png', 'delivery_proof', v_rider);
  begin
    perform public.rider_undo_pickup(v_order_id, v_rider);
    raise exception 'D71 TEST: undo pickup allowed after delivery proof';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%Delivery proof is already attached%' then
      raise exception 'D71 TEST: unexpected proof undo guard error: %', v_err;
    end if;
  end;

  perform public.rider_mark_delivered(v_order_id, v_rider, 300, 'D71 Recipient');
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'completed' or v_order.rider_collect_due <> 300 then
    raise exception 'D71 TEST: rider delivery/collect due wrong (%, %)',
      v_order.status, v_order.rider_collect_due;
  end if;

  v_rem := public.submit_rider_remittance(
    v_rider, array[v_delivery_id], v_maribank, null, 'D71-REM-REF', 'D71 bank remittance'
  );
  v_rem := public.verify_rider_remittance(v_rem.id, v_owner, true);
  select * into v_payment from public.payments
   where order_id = v_order_id and submitted_by_kind = 'rider' and rider_remittance_id = v_rem.id
   limit 1;
  if not found then
    raise exception 'D71 TEST: rider remittance payment not created';
  end if;
  if v_payment.method_id <> v_maribank or v_payment.customer_method_label <> 'Cash on delivery' then
    raise exception 'D71 TEST: rider payment method/label wrong (% / %)',
      v_payment.method_id, v_payment.customer_method_label;
  end if;
  if exists (
    select 1 from public.payments
     where submitted_by_kind = 'rider' and kind = 'payment'
       and customer_method_label is null
  ) then
    raise exception 'D71 TEST: existing rider payments missing customer_method_label backfill';
  end if;

  raise notice 'D-71 DOWNPAYMENT/RIDER WORKFLOW SQL CHECKS PASSED';
end;
$$;

rollback;
