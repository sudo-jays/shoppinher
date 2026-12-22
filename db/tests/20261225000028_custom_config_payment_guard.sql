-- D-80 assertions: custom order enable/disable config + hard minimum-downpayment guard.
-- Run inside a rolled-back transaction:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261225000028_custom_config_payment_guard.sql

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
  v_date date := ((now() at time zone 'Asia/Manila')::date + 2);
  v_payload jsonb;
  v_custom_order public.orders%rowtype;
  v_website_order public.orders%rowtype;
  v_quote public.quotes%rowtype;
  v_err text;
  v_item uuid;
begin
  select id into v_gcash from public.payment_methods where code = 'gcash';
  select id into v_slot from public.time_slots where is_active order by sort_order limit 1;
  if v_gcash is null or v_slot is null then
    raise exception 'D80 TEST: missing payment/slot fixtures';
  end if;

  insert into public.branches (code, name, is_active, accepts_online_pickup)
  values ('D80T', 'D80 Test Branch', true, true) returning id into v_branch;
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d80-owner@test.local', 'D80 Owner', true) returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d80-cashier@test.local', 'D80 Cashier', true) returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('ZX', 'D80 Test Cat', 'd80-test-cat', 97, true) returning id into v_cat;
  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos,
    is_customizable, lead_time_hours
  ) values (v_cat, 1, 'D80 Website Bouquet', 'd80-website-bouquet', 'active', true, true, true, 0)
  returning id into v_product;
  insert into public.product_variants (product_id, variant_no, sku, name, price, is_active)
  values (v_product, 1, 'ZX-0001-01', 'Classic', 1200, true) returning id into v_variant;

  -- 1. Setting default true + helper.
  if not public.custom_orders_enabled() then
    raise exception 'D80 TEST: custom_orders_enabled should default to true';
  end if;

  -- Disable all seeded option groups for deterministic Build-your-own request.
  update public.option_groups set is_active = false;

  v_payload := jsonb_build_object(
    'start_type', 'build', 'size_tier', 'Small', 'qty', 1,
    'option_ids', '[]'::jsonb,
    'request_notes', 'D80 custom request',
    'fulfillment_type', 'pickup', 'branch_id', v_branch,
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D80 Custom Buyer', 'buyer_email', 'd80-custom@example.com',
    'buyer_mobile', '09170000801', 'email_verified', true
  );
  v_custom_order := public.place_custom_request(v_payload);
  if v_custom_order.status <> 'quote_pending' then
    raise exception 'D80 TEST: custom request should start quote_pending (%)', v_custom_order.status;
  end if;

  -- 2. Disabling custom orders blocks all new quote_pending inserts (public + staff).
  update public.settings set value = 'false'::jsonb where key = 'custom_orders_enabled';
  if public.custom_orders_enabled() then
    raise exception 'D80 TEST: custom_orders_enabled should be false after update';
  end if;

  v_err := null;
  begin
    perform public.place_custom_request(v_payload);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%disabled%' then
    raise exception 'D80 TEST: disabled custom feature should reject place_custom_request (got: %)',
      coalesce(v_err, 'no error');
  end if;

  v_err := null;
  begin
    insert into public.orders (
      order_no, branch_id, source, status, payment_status, fulfillment_type,
      fulfillment_date, slot_id, subtotal, delivery_fee_status, other_charges,
      total, tracking_token, created_by
    ) values (
      public.next_code('SH', null, 'SH', 3), v_branch, 'facebook', 'quote_pending', 'unpaid',
      'pickup', v_date, v_slot, 0, 'not_applicable', 0, 0,
      public.generate_tracking_token(), v_cashier
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%disabled%' then
    raise exception 'D80 TEST: disabled custom feature should block direct quote_pending insert (got: %)',
      coalesce(v_err, 'no error');
  end if;

  -- Existing in-flight quotes can still be quoted/answered while disabled.
  select id into v_item from public.order_items where order_id = v_custom_order.id;
  update public.order_items set unit_price = 600 where id = v_item;
  v_quote := public.send_quote(v_custom_order.id, v_owner, 'Existing quote while disabled', 24, null);
  if v_quote.version <> 1 then
    raise exception 'D80 TEST: send_quote on existing request should still work while disabled';
  end if;
  perform public.respond_quote(v_custom_order.id, 'request_changes', 'Adjust while disabled');
  select * into v_custom_order from public.orders where id = v_custom_order.id;
  if v_custom_order.status <> 'quote_pending' then
    raise exception 'D80 TEST: existing quote response should still work while disabled (%)',
      v_custom_order.status;
  end if;

  -- 3. Website order with cash-on-pickup preference cannot be confirmed below ₱500.
  v_payload := jsonb_build_object(
    'branch_id', v_branch, 'fulfillment_type', 'pickup',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D80 Website Buyer', 'buyer_email', 'd80-web@example.com',
    'buyer_mobile', '09170000802', 'email_verified', true,
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
  );
  v_website_order := public.place_online_order(v_payload);
  if v_website_order.status <> 'awaiting_payment'
     or v_website_order.min_payment_required <> 500 then
    raise exception 'D80 TEST: website order should start awaiting with min 500 (% / %)',
      v_website_order.status, v_website_order.min_payment_required;
  end if;

  -- D-81 guard: Cash on Pickup cannot even be chosen while downpayment is outstanding.
  v_err := null;
  begin
    update public.orders
       set payment_intent = 'cash_on_pickup', payment_intent_at = now()
     where id = v_website_order.id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%downpayment%' then
    raise exception 'D80 TEST: cash-on-pickup preference should be blocked before downpayment (got: %)',
      coalesce(v_err, 'no error');
  end if;

  -- Staff confirm (even with owner override reason) must fail.
  v_err := null;
  begin
    perform public.set_order_status(
      v_website_order.id, 'confirmed', v_owner, true, true, false,
      'customer chose cash on pickup', true
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%Minimum downpayment%' then
    raise exception 'D80 TEST: cash-on-pickup order confirmed without downpayment (got: %)',
      coalesce(v_err, 'no error');
  end if;

  -- Direct UPDATE cannot bypass the trigger either.
  v_err := null;
  begin
    update public.orders set status = 'confirmed' where id = v_website_order.id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%Minimum downpayment%' then
    raise exception 'D80 TEST: direct update bypassed confirmation minimum guard (got: %)',
      coalesce(v_err, 'no error');
  end if;

  -- Partial 200 still cannot confirm; reaching 500 auto-confirms with shelf code.
  perform public.record_staff_payment(v_website_order.id, v_gcash, 'payment', 200, 'D80-P1', v_cashier);
  select * into v_website_order from public.orders where id = v_website_order.id;
  if v_website_order.status <> 'awaiting_payment' or v_website_order.amount_paid <> 200 then
    raise exception 'D80 TEST: partial 200 should stay awaiting (% / %)',
      v_website_order.status, v_website_order.amount_paid;
  end if;
  v_err := null;
  begin
    perform public.set_order_status(
      v_website_order.id, 'confirmed', v_owner, true, true, false, 'still short', true
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%Minimum downpayment%' then
    raise exception 'D80 TEST: partial 200 confirmation should be blocked (got: %)',
      coalesce(v_err, 'no error');
  end if;
  perform public.record_staff_payment(v_website_order.id, v_gcash, 'payment', 300, 'D80-P2', v_cashier);
  select * into v_website_order from public.orders where id = v_website_order.id;
  if v_website_order.status <> 'confirmed' or v_website_order.shelf_no is null
     or v_website_order.amount_paid <> 500 then
    raise exception 'D80 TEST: reaching 500 did not auto-confirm (% / % / %)',
      v_website_order.status, v_website_order.shelf_no, v_website_order.amount_paid;
  end if;
  update public.orders
     set payment_intent = 'cash_on_pickup', payment_intent_at = now()
   where id = v_website_order.id;
  select * into v_website_order from public.orders where id = v_website_order.id;
  if v_website_order.payment_intent <> 'cash_on_pickup' then
    raise exception 'D80 TEST: cash preference should be allowed after downpayment confirmed';
  end if;

  -- Restore setting for other tests / rolled back anyway.
  update public.settings set value = 'true'::jsonb where key = 'custom_orders_enabled';
  raise notice 'D80 CUSTOM CONFIG / PAYMENT GUARD SQL CHECKS PASSED';
end;
$$;

rollback;
