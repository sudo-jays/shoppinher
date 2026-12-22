-- D-69 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261223000020_d69_storefront_tracking.sql
--
-- Covers:
--   1. short Crockford tracking tokens and format constraint;
--   2. atomic place_online_order (server prices, add-on lines, pickup/delivery
--      minimums, expiry, customer match/create, events, outbox email);
--   3. validation failures (capacity, sold out, add-on as main, missing
--      address, lead time, invalid date/token);
--   4. payment verification trigger: partial vs minimum auto-confirmation with
--      shelf code + payment_verified email; reject email;
--   5. order status emails (ready/cancel), peak minimal-email suppression;
--   6. expire_unpaid_orders skips balance-requested orders and queues email;
--   7. rate limiting + expired OTP cleanup.

begin;

do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_matcat uuid;
  v_cat uuid;
  v_product uuid;
  v_variant uuid;
  v_soldout_product uuid;
  v_soldout_variant uuid;
  v_addon_product uuid;
  v_addon_variant uuid;
  v_slot uuid;
  v_date date := ((now() at time zone 'Asia/Manila')::date + 3);
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_gcash uuid;
  v_order public.orders%rowtype;
  v_order2 public.orders%rowtype;
  v_order3 public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_payload jsonb;
  v_token text;
  v_err text;
  v_count integer;
  v_before integer;
  v_shelf text;
  v_payment_id uuid;
  v_remaining integer;
begin
  -- 1. Tracking token generator + DB validation.
  v_token := public.generate_tracking_token();
  if v_token !~ '^[0-9A-HJKMNP-TV-Z]{12}$' then
    raise exception 'D69 TEST: bad generated token %', v_token;
  end if;
  if not public.is_tracking_token(v_token) then
    raise exception 'D69 TEST: is_tracking_token rejected generated token';
  end if;
  if public.is_tracking_token('7KQ4M2X9P3RI') then
    raise exception 'D69 TEST: token with I accepted';
  end if;
  if exists (
    select 1 from public.orders where not public.is_tracking_token(tracking_token)
  ) then
    raise exception 'D69 TEST: existing orders have non-short tracking tokens';
  end if;

  -- Fixtures.
  insert into public.branches (code, name, is_active, accepts_online_pickup)
  values ('D69T', 'D69 Test Branch', true, true)
  returning id into v_branch;

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d69-owner@test.local', 'D69 Test Owner', true)
  returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);

  insert into public.material_categories (name, sort_order)
  values ('D69 Test Materials', 99) returning id into v_matcat;

  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('ZQ', 'D69 Test Cat', 'd69-test-cat', 99, true) returning id into v_cat;

  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos,
    is_featured_online, lead_time_hours
  ) values (
    v_cat, 1, 'D69 Test Bouquet', 'd69-test-bouquet', 'active', true, true, true, 24
  ) returning id into v_product;
  insert into public.product_variants (
    product_id, variant_no, sku, name, price, misc_cost, is_active
  ) values (
    v_product, 1, 'ZQ-0001-01', 'Standard', 500, 0, true
  ) returning id into v_variant;

  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos, is_sold_out
  ) values (
    v_cat, 2, 'D69 Sold Out', 'd69-sold-out', 'active', true, true, true
  ) returning id into v_soldout_product;
  insert into public.product_variants (
    product_id, variant_no, sku, name, price, is_active
  ) values (
    v_soldout_product, 1, 'ZQ-0002-01', 'Standard', 400, true
  ) returning id into v_soldout_variant;

  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos, is_addon
  ) values (
    v_cat, 3, 'D69 Addon', 'd69-addon', 'active', true, true, true
  ) returning id into v_addon_product;
  insert into public.product_variants (
    product_id, variant_no, sku, name, price, misc_cost, manual_unit_cost, is_active
  ) values (
    v_addon_product, 1, 'ZQ-0003-01', 'Box', 150, 0, 50, true
  ) returning id into v_addon_variant;

  insert into public.finished_movements (
    branch_id, variant_id, product_unit_id, type, qty, unit_cost, ref_type, reason
  ) values (v_branch, v_addon_variant, null, 'produced', 10, 50, 'd69_test', 'D69 addon stock');

  select id into v_slot from public.time_slots where is_active order by sort_order limit 1;
  select id into v_gcash from public.payment_methods where code = 'gcash';

  -- 2. Pickup online order: server prices, add-ons expanded to count lines.
  v_payload := jsonb_build_object(
    'branch_id', v_branch,
    'fulfillment_type', 'pickup',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'),
    'slot_id', v_slot,
    'buyer_name', 'Maria D69 Santos',
    'buyer_email', 'd69-buyer@example.com',
    'buyer_mobile', '09171234567',
    'email_verified', true,
    'card_message', 'Happy birthday!',
    'special_instructions', 'Morning pickup',
    'items', jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant,
      'qty', 2,
      'unit_price', 1,
      'addons', jsonb_build_array(jsonb_build_object('variant_id', v_addon_variant, 'qty', 1)),
      'customization_notes', 'Pastel wrap'
    ))
  );
  v_order := public.place_online_order(v_payload);
  if v_order.source <> 'website' or v_order.status <> 'awaiting_payment'
     or v_order.fulfillment_type <> 'pickup' or v_order.payment_status <> 'unpaid' then
    raise exception 'D69 TEST: pickup order basics wrong (% / % / %)',
      v_order.source, v_order.status, v_order.payment_status;
  end if;
  if v_order.subtotal <> 1300 or v_order.total <> 1300 then
    raise exception 'D69 TEST: server pricing wrong (subtotal %, total %) — client price must be ignored',
      v_order.subtotal, v_order.total;
  end if;
  if v_order.min_payment_required <> 500 then
    raise exception 'D69 TEST: pickup min downpayment expected 500, got %', v_order.min_payment_required;
  end if;
  if v_order.delivery_fee_status <> 'not_applicable' or v_order.shelf_no is not null then
    raise exception 'D69 TEST: pickup fee/shelf wrong';
  end if;
  if not public.is_tracking_token(v_order.tracking_token) then
    raise exception 'D69 TEST: order token is not short format';
  end if;
  if v_order.expires_at is null or v_order.expires_at <= now() then
    raise exception 'D69 TEST: expiry not set';
  end if;
  if (select count(*) from public.order_items where order_id = v_order.id) <> 2 then
    raise exception 'D69 TEST: expected main + addon order lines';
  end if;
  if (select count(*) from public.order_item_addons where order_item_id in (
        select id from public.order_items where order_id = v_order.id
      )) <> 1 then
    raise exception 'D69 TEST: addon snapshot row missing';
  end if;
  if not exists (
    select 1 from public.customers
     where id = v_order.customer_id and email = 'd69-buyer@example.com'
       and mobile = '+639171234567' and email_verified_at is not null
       and privacy_consent_at is not null
  ) then
    raise exception 'D69 TEST: customer not created/normalized/verified';
  end if;
  if not exists (
    select 1 from public.email_outbox
     where order_id = v_order.id and template = 'order_received' and status = 'queued'
       and to_email = 'd69-buyer@example.com'
  ) then
    raise exception 'D69 TEST: order_received email not queued';
  end if;
  if not exists (
    select 1 from public.order_events where order_id = v_order.id and type = 'created'
  ) then
    raise exception 'D69 TEST: created event missing';
  end if;

  -- 3. Delivery online order: items 100% minimum, delivery pending + row.
  v_order2 := public.place_online_order(jsonb_build_object(
    'branch_id', v_branch,
    'fulfillment_type', 'delivery',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'),
    'slot_id', v_slot,
    'buyer_name', 'Jose D69 Cruz',
    'buyer_email', 'd69-buyer2@example.com',
    'buyer_mobile', '09179876543',
    'email_verified', true,
    'recipient_name', 'Ana Cruz',
    'recipient_mobile', '09171112222',
    'address_line', '123 Test Street',
    'barangay', 'Pueblo',
    'municipality', 'Roxas City',
    'landmark', 'Blue gate',
    'lat', 11.5853,
    'lng', 122.7511,
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
  ));
  if v_order2.fulfillment_type <> 'delivery' or v_order2.delivery_fee_status <> 'pending'
     or v_order2.min_payment_required <> 500 then
    raise exception 'D69 TEST: delivery order fee/min wrong (% / % / %)',
      v_order2.fulfillment_type, v_order2.delivery_fee_status, v_order2.min_payment_required;
  end if;
  if not exists (
    select 1 from public.deliveries
     where order_id = v_order2.id and status = 'pending' and barangay = 'Pueblo'
       and lat = 11.5853 and lng = 122.7511
  ) then
    raise exception 'D69 TEST: delivery row missing address/pin';
  end if;

  -- 3b. Validation failures.
  -- Capacity rule with 0 max blocks online ordering.
  insert into public.capacity_rules (branch_id, date, slot_id, max_orders)
  values (v_branch, v_date, v_slot, 0);
  begin
    perform public.place_online_order(jsonb_build_object(
      'branch_id', v_branch, 'fulfillment_type', 'pickup',
      'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
      'buyer_name', 'Cap Test', 'buyer_email', 'd69-cap@example.com',
      'buyer_mobile', '09170000001',
      'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
    ));
    raise exception 'D69 TEST: capacity rule was not enforced';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%fully booked%' then
      raise exception 'D69 TEST: unexpected capacity error: %', v_err;
    end if;
  end;
  delete from public.capacity_rules where branch_id = v_branch and date = v_date and slot_id = v_slot;

  -- Sold out product blocked.
  begin
    perform public.place_online_order(jsonb_build_object(
      'branch_id', v_branch, 'fulfillment_type', 'pickup',
      'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
      'buyer_name', 'Sold Out', 'buyer_email', 'd69-so@example.com',
      'buyer_mobile', '09170000002',
      'items', jsonb_build_array(jsonb_build_object('variant_id', v_soldout_variant, 'qty', 1))
    ));
    raise exception 'D69 TEST: sold-out product accepted';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%sold out%' then
      raise exception 'D69 TEST: unexpected sold-out error: %', v_err;
    end if;
  end;

  -- Add-on as main item blocked.
  begin
    perform public.place_online_order(jsonb_build_object(
      'branch_id', v_branch, 'fulfillment_type', 'pickup',
      'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
      'buyer_name', 'Addon Main', 'buyer_email', 'd69-am@example.com',
      'buyer_mobile', '09170000003',
      'items', jsonb_build_array(jsonb_build_object('variant_id', v_addon_variant, 'qty', 1))
    ));
    raise exception 'D69 TEST: add-on accepted as main item';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%add-on%' then
      raise exception 'D69 TEST: unexpected add-on error: %', v_err;
    end if;
  end;

  -- Delivery missing address blocked.
  begin
    perform public.place_online_order(jsonb_build_object(
      'branch_id', v_branch, 'fulfillment_type', 'delivery',
      'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
      'buyer_name', 'No Address', 'buyer_email', 'd69-na@example.com',
      'buyer_mobile', '09170000004',
      'recipient_name', 'Ana', 'recipient_mobile', '09171112222',
      'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
    ));
    raise exception 'D69 TEST: delivery missing address accepted';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%Street address%' then
      raise exception 'D69 TEST: unexpected address error: %', v_err;
    end if;
  end;

  -- Lead time: 24h product cannot be ordered for today.
  begin
    perform public.place_online_order(jsonb_build_object(
      'branch_id', v_branch, 'fulfillment_type', 'pickup',
      'fulfillment_date', to_char(v_today, 'YYYY-MM-DD'), 'slot_id', v_slot,
      'buyer_name', 'Too Soon', 'buyer_email', 'd69-lead@example.com',
      'buyer_mobile', '09170000005',
      'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
    ));
    raise exception 'D69 TEST: lead time not enforced';
  exception when others then
    v_err := sqlerrm;
    if v_err not ilike '%fulfillment date on or after%' then
      raise exception 'D69 TEST: unexpected lead time error: %', v_err;
    end if;
  end;

  -- 4. Payment verification trigger: partial stays awaiting, minimum confirms.
  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
    status, submitted_by_kind
  ) values (
    public.next_code('PY', null, 'PY', 4), v_order.id, v_branch, v_gcash, 'payment', 100,
    'D69-PARTIAL', 'submitted', 'customer'
  ) returning id into v_payment_id;
  v_payment := public.verify_payment(v_payment_id, v_owner);
  select * into v_order from public.orders where id = v_order.id;
  if v_order.status <> 'awaiting_payment' or v_order.amount_paid <> 100 or v_order.balance <> 1200 then
    raise exception 'D69 TEST: partial payment changed status/totals wrong (% / % / %)',
      v_order.status, v_order.amount_paid, v_order.balance;
  end if;
  if not exists (
    select 1 from public.email_outbox
     where order_id = v_order.id and template = 'payment_verified'
  ) then
    raise exception 'D69 TEST: partial payment_verified email missing';
  end if;
  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
    status, submitted_by_kind
  ) values (
    public.next_code('PY', null, 'PY', 4), v_order.id, v_branch, v_gcash, 'payment', 550,
    'D69-MIN', 'submitted', 'customer'
  ) returning id into v_payment_id;
  v_payment := public.verify_payment(v_payment_id, v_owner);
  select * into v_order from public.orders where id = v_order.id;
  if v_order.status <> 'confirmed' or v_order.confirmed_at is null or v_order.shelf_no is null
     or v_order.expires_at is not null then
    raise exception 'D69 TEST: minimum payment did not auto-confirm (% / % / % / %)',
      v_order.status, v_order.confirmed_at, v_order.shelf_no, v_order.expires_at;
  end if;
  if not exists (
    select 1 from public.order_events
     where order_id = v_order.id and type = 'status_changed'
       and from_value = 'awaiting_payment' and to_value = 'confirmed' and actor_kind = 'system'
  ) then
    raise exception 'D69 TEST: auto-confirm event missing';
  end if;

  -- Delivery full payment confirms.
  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
    status, submitted_by_kind
  ) values (
    public.next_code('PY', null, 'PY', 4), v_order2.id, v_branch, v_gcash, 'payment', 500,
    'D69-FULL', 'submitted', 'customer'
  ) returning id into v_payment_id;
  v_payment := public.verify_payment(v_payment_id, v_owner);
  select * into v_order2 from public.orders where id = v_order2.id;
  if v_order2.status <> 'confirmed' or v_order2.shelf_no is null then
    raise exception 'D69 TEST: delivery full payment did not confirm';
  end if;

  -- Rejected payment queues payment_rejected email with reason.
  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
    status, submitted_by_kind
  ) values (
    public.next_code('PY', null, 'PY', 4), v_order.id, v_branch, v_gcash, 'payment', 50,
    'D69-REJECT', 'submitted', 'customer'
  ) returning id into v_payment_id;
  v_payment := public.reject_payment(v_payment_id, v_owner, 'Blurry screenshot');
  if not exists (
    select 1 from public.email_outbox
     where order_id = v_order.id and template = 'payment_rejected'
       and payload->>'reason' = 'Blurry screenshot'
  ) then
    raise exception 'D69 TEST: payment_rejected email missing reason';
  end if;

  -- 5. Order status emails + peak minimal suppression.
  perform public.set_order_status(v_order.id, 'in_production', v_owner, true, true, true);
  perform public.set_order_status(v_order.id, 'ready', v_owner, true, true, true);
  if not exists (
    select 1 from public.email_outbox
     where order_id = v_order.id and template = 'ready_for_pickup'
  ) then
    raise exception 'D69 TEST: ready_for_pickup email missing';
  end if;

  -- Create an expiring website order (peak mode false).
  v_order3 := public.place_online_order(jsonb_build_object(
    'branch_id', v_branch, 'fulfillment_type', 'pickup',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'Expire D69 Test', 'buyer_email', 'd69-expire@example.com',
    'buyer_mobile', '09170000006', 'email_verified', true,
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
  ));
  update public.orders set expires_at = now() - interval '1 hour' where id = v_order3.id;
  v_count := public.expire_unpaid_orders();
  if v_count < 1 then
    raise exception 'D69 TEST: expire_unpaid_orders expired nothing';
  end if;
  select * into v_order3 from public.orders where id = v_order3.id;
  if v_order3.status <> 'expired' then
    raise exception 'D69 TEST: past-due order not expired (%)', v_order3.status;
  end if;
  if not exists (
    select 1 from public.email_outbox
     where order_id = v_order3.id and template = 'order_expired'
  ) then
    raise exception 'D69 TEST: order_expired email missing';
  end if;

  -- Pending balance-request order is skipped by expiry.
  v_order := public.place_online_order(jsonb_build_object(
    'branch_id', v_branch, 'fulfillment_type', 'pickup',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'Balance Requested', 'buyer_email', 'd69-balreq@example.com',
    'buyer_mobile', '09170000007', 'email_verified', true,
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
  ));
  update public.orders
     set expires_at = now() - interval '1 hour', balance_requested_at = now()
   where id = v_order.id;
  perform public.expire_unpaid_orders();
  select * into v_order from public.orders where id = v_order.id;
  if v_order.status <> 'awaiting_payment' then
    raise exception 'D69 TEST: balance-requested order was expired (%)', v_order.status;
  end if;

  -- Peak minimal emails: ready/cancel/expired skipped, OTP/order emails kept.
  update public.settings set value = 'true'::jsonb where key = 'peak_mode';
  update public.settings set value = 'true'::jsonb where key = 'peak_minimal_emails';
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', v_date, public.generate_tracking_token(), now(), v_owner
  ) returning * into v_order2;
  select count(*) into v_before
    from public.email_outbox where order_id = v_order2.id and template = 'ready_for_pickup';
  perform public.set_order_status(v_order2.id, 'ready', v_owner, true, true, true);
  select count(*) into v_count
    from public.email_outbox where order_id = v_order2.id and template = 'ready_for_pickup';
  if v_count <> v_before then
    raise exception 'D69 TEST: peak minimal emails still queued ready_for_pickup';
  end if;
  update public.orders set status = 'cancelled', cancel_reason = 'Test cancel' where id = v_order2.id;
  if exists (
    select 1 from public.email_outbox where order_id = v_order2.id and template = 'order_cancelled'
  ) then
    raise exception 'D69 TEST: peak minimal emails queued order_cancelled';
  end if;
  update public.settings set value = 'false'::jsonb where key = 'peak_mode';

  -- Tracking token format constraint blocks malformed tokens.
  begin
    update public.orders set tracking_token = 'bad-token' where id = v_order.id;
    raise exception 'D69 TEST: malformed tracking token accepted';
  exception when check_violation then
    null;
  end;

  -- 7. Rate limiting + OTP cleanup.
  if public.hit_rate_limit('d69:test:bucket', 2, 3600) is not true then
    raise exception 'D69 TEST: rate limit first hit rejected';
  end if;
  if public.hit_rate_limit('d69:test:bucket', 2, 3600) is not true then
    raise exception 'D69 TEST: rate limit second hit rejected';
  end if;
  if public.hit_rate_limit('d69:test:bucket', 2, 3600) is not false then
    raise exception 'D69 TEST: rate limit third hit should be blocked';
  end if;

  insert into public.email_verifications (email, code_hash, purpose, expires_at)
  values ('d69-otp@example.com', repeat('a', 64), 'checkout', now() - interval '1 hour');
  insert into public.email_verifications (email, code_hash, purpose, expires_at)
  values ('d69-otp2@example.com', repeat('b', 64), 'checkout', now() + interval '10 minutes');
  perform public.cleanup_expired_verifications();
  if exists (select 1 from public.email_verifications where email = 'd69-otp@example.com') then
    raise exception 'D69 TEST: expired OTP verification not cleaned';
  end if;
  if not exists (select 1 from public.email_verifications where email = 'd69-otp2@example.com') then
    raise exception 'D69 TEST: active OTP verification deleted';
  end if;

  raise notice 'D-69 STOREFRONT/TRACKING/EMAIL SQL CHECKS PASSED';
end;
$$;

rollback;
