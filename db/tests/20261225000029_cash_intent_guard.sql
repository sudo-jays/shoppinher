-- D-81 assertions: Cash on Pickup/Delivery preference requires verified
-- minimum downpayment first; cash remains available for the remaining balance
-- after automatic confirmation. Rolled-back transaction test.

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
  v_order public.orders%rowtype;
  v_err text;
begin
  select id into v_gcash from public.payment_methods where code = 'gcash';
  select id into v_slot from public.time_slots where is_active order by sort_order limit 1;
  if v_gcash is null or v_slot is null then
    raise exception 'D81 TEST: missing payment/slot fixtures';
  end if;

  insert into public.branches (code, name, is_active, accepts_online_pickup)
  values ('D81T', 'D81 Test Branch', true, true) returning id into v_branch;
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d81-owner@test.local', 'D81 Owner', true) returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d81-cashier@test.local', 'D81 Cashier', true) returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('ZW', 'D81 Test Cat', 'd81-test-cat', 96, true) returning id into v_cat;
  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos,
    is_customizable, lead_time_hours
  ) values (v_cat, 1, 'D81 Website Bouquet', 'd81-website-bouquet', 'active', true, true, true, 0)
  returning id into v_product;
  insert into public.product_variants (product_id, variant_no, sku, name, price, is_active)
  values (v_product, 1, 'ZW-0001-01', 'Classic', 1000, true) returning id into v_variant;

  v_payload := jsonb_build_object(
    'branch_id', v_branch, 'fulfillment_type', 'pickup',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D81 Buyer', 'buyer_email', 'd81@example.com',
    'buyer_mobile', '09170000811', 'email_verified', true,
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
  );
  v_order := public.place_online_order(v_payload);
  if v_order.status <> 'awaiting_payment' or v_order.min_payment_required <> 500 then
    raise exception 'D81 TEST: website order should await ₱500 minimum (% / %)',
      v_order.status, v_order.min_payment_required;
  end if;

  -- 1. Cash preference blocked while awaiting below minimum.
  v_err := null;
  begin
    update public.orders
       set payment_intent = 'cash_on_pickup', payment_intent_at = now()
     where id = v_order.id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%downpayment%' then
    raise exception 'D81 TEST: cash-on-pickup should be blocked before downpayment (got: %)',
      coalesce(v_err, 'no error');
  end if;

  -- 2. Partial payment 200 still blocked.
  perform public.record_staff_payment(v_order.id, v_gcash, 'payment', 200, 'D81-P1', v_cashier);
  v_err := null;
  begin
    update public.orders
       set payment_intent = 'cash_on_pickup', payment_intent_at = now()
     where id = v_order.id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%downpayment%' then
    raise exception 'D81 TEST: cash-on-pickup should still be blocked at ₱200 (got: %)',
      coalesce(v_err, 'no error');
  end if;

  -- 3. Reaching minimum downpayment auto-confirms; cash preference then allowed for balance.
  perform public.record_staff_payment(v_order.id, v_gcash, 'payment', 300, 'D81-P2', v_cashier);
  select * into v_order from public.orders where id = v_order.id;
  if v_order.status <> 'confirmed' or v_order.amount_paid <> 500 or v_order.balance <> 500 then
    raise exception 'D81 TEST: minimum payment should confirm order with ₱500 balance (% / % / %)',
      v_order.status, v_order.amount_paid, v_order.balance;
  end if;
  update public.orders
     set payment_intent = 'cash_on_pickup', payment_intent_at = now()
   where id = v_order.id;
  select * into v_order from public.orders where id = v_order.id;
  if v_order.payment_intent <> 'cash_on_pickup' then
    raise exception 'D81 TEST: cash preference should be allowed after confirmation';
  end if;

  -- 4. Delivery order: cash on delivery preference also blocked before downpayment.
  v_payload := jsonb_build_object(
    'branch_id', v_branch, 'fulfillment_type', 'delivery',
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D81 Delivery Buyer', 'buyer_email', 'd81-del@example.com',
    'buyer_mobile', '09170000812', 'email_verified', true,
    'recipient_name', 'D81 Recipient', 'recipient_mobile', '09170000813',
    'address_line', '123 Test St', 'barangay', 'Test Brgy', 'municipality', 'Roxas City',
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1))
  );
  v_order := public.place_online_order(v_payload);
  v_err := null;
  begin
    update public.orders
       set payment_intent = 'cash_on_delivery', payment_intent_at = now()
     where id = v_order.id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not ilike '%downpayment%' then
    raise exception 'D81 TEST: cash-on-delivery should be blocked before downpayment (got: %)',
      coalesce(v_err, 'no error');
  end if;

  raise notice 'D81 CASH INTENT DOWNPAYMENT GUARD SQL CHECKS PASSED';
end;
$$;

rollback;
