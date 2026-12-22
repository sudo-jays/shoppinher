-- D-78 custom orders & quotes assertions (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261225000024_custom_orders_quotes.sql
--
-- Covers FR-CUS-01..06 + guardrails:
--   * standard option groups seeded; required option validation
--   * custom request -> quote_pending with unpriced draft lines, options,
--     reference photos, recipe prefill (product path) and Build your own tier
--   * payments blocked and direct staff status shortcuts blocked during quotes
--   * versioned send_quote (delivery fee, expiry, snapshot, quote email)
--   * request changes -> quote_pending -> v2 send
--   * accept -> awaiting_payment, accepted quote locks lines + recipe
--   * minimum downpayment applies after accept and auto-confirms order
--   * decline -> cancelled
--   * expire_quotes -> quote expired + order cancelled
--   * resend_quote queues another quote email

begin;

do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_cashier uuid;
  v_cat uuid;
  v_product uuid;
  v_variant uuid;
  v_material uuid;
  v_slot uuid;
  v_gcash uuid;
  v_group uuid;
  v_option uuid;
  v_date date := ((now() at time zone 'Asia/Manila')::date + 2);
  v_payload jsonb;
  v_quote public.quotes%rowtype;
  v_quote2 public.quotes%rowtype;
  v_order public.orders%rowtype;
  v_order_id uuid;
  v_item_id uuid;
  v_second_order uuid;
  v_expire_order uuid;
  v_count integer;
  v_err text;
  v_outbox jsonb;
  v_row record;
begin
  -- Fixtures
  select id into v_slot from public.time_slots where is_active order by sort_order limit 1;
  select id into v_gcash from public.payment_methods where code = 'gcash';
  if v_slot is null or v_gcash is null then
    raise exception 'D78 TEST: missing slot/payment fixtures';
  end if;

  insert into public.branches (code, name, is_active, accepts_online_pickup)
  values ('D78T', 'D78 Test Branch', true, true) returning id into v_branch;
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d78-owner@test.local', 'D78 Owner', true) returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d78-cashier@test.local', 'D78 Cashier', true) returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('ZY', 'D78 Test Cat', 'd78-test-cat', 98, true) returning id into v_cat;
  insert into public.materials (category_id, name, stock_unit, unit_cost)
  values ((select id from public.material_categories limit 1), 'D78 Test Flower', 'stem', 25)
  returning id into v_material;
  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos,
    is_customizable, lead_time_hours
  ) values (v_cat, 1, 'D78 Custom Design', 'd78-custom-design', 'active', true, true, true, 0)
  returning id into v_product;
  insert into public.product_variants (product_id, variant_no, sku, name, price, is_active)
  values (v_product, 1, 'ZY-0001-01', 'Classic', 1000, true) returning id into v_variant;
  insert into public.recipe_items (variant_id, material_id, quantity)
  values (v_variant, v_material, 3);

  -- Standard option groups were seeded by the migration.
  for v_row in
    select name from public.option_groups
     where name in ('Main flower', 'Flower color', 'Wrapper type', 'Wrapper color', 'Ribbon', 'Fillers', 'Add-ons')
  loop
    null;
  end loop;
  if (select count(*) from public.option_groups
       where name in ('Main flower', 'Flower color', 'Wrapper type', 'Wrapper color', 'Ribbon', 'Fillers', 'Add-ons')) < 7 then
    raise exception 'D78 TEST: standard option groups are missing';
  end if;

  -- Deterministic option fixtures for this transaction.
  update public.option_groups set is_active = false;
  insert into public.option_groups (name, input_type, is_required, sort_order, is_active)
  values ('D78 Main flower', 'single', true, 1, true) returning id into v_group;
  insert into public.options (group_id, name, sort_order, is_active)
  values (v_group, 'D78 Rose', 1, true) returning id into v_option;
  insert into public.option_groups (name, input_type, is_required, sort_order, is_active)
  values ('D78 Extras', 'multi', false, 2, true);

  -- 1. Missing required option is rejected.
  v_payload := jsonb_build_object(
    'start_type', 'build', 'size_tier', 'Medium', 'qty', 1,
    'option_ids', '[]'::jsonb,
    'fulfillment_type', 'pickup', 'branch_id', v_branch,
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D78 Buyer', 'buyer_email', 'd78@example.com',
    'buyer_mobile', '09170000781', 'email_verified', true
  );
  v_err := null;
  begin
    perform public.place_custom_request(v_payload);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%D78 Main flower%' then
    raise exception 'D78 TEST: missing required option should fail (got: %)', coalesce(v_err, 'no error');
  end if;

  -- 2. Product custom request (delivery): quote_pending, unpriced draft line,
  --    options snapshot, reference photo attachment, recipe prefill.
  v_payload := jsonb_build_object(
    'start_type', 'product', 'product_id', v_product, 'variant_id', v_variant,
    'qty', 1, 'option_ids', jsonb_build_array(v_option),
    'request_notes', 'Please use soft pink tones',
    'reference_paths', jsonb_build_array('custom-references/test-photo.png'),
    'fulfillment_type', 'delivery', 'branch_id', v_branch,
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D78 Buyer', 'buyer_email', 'd78@example.com',
    'buyer_mobile', '09170000781', 'email_verified', true,
    'recipient_name', 'D78 Recipient', 'recipient_mobile', '09170000782',
    'address_line', '123 Test St', 'barangay', 'Test Brgy', 'municipality', 'Roxas City'
  );
  v_order := public.place_custom_request(v_payload);
  v_order_id := v_order.id;
  if v_order.status <> 'quote_pending' or v_order.total <> 0 or v_order.min_payment_required <> 0
     or v_order.expires_at is not null or v_order.delivery_fee_status <> 'pending' then
    raise exception 'D78 TEST: custom request order fields wrong (%, %, %, %, %)',
      v_order.status, v_order.total, v_order.min_payment_required, v_order.expires_at, v_order.delivery_fee_status;
  end if;
  select id, unit_price, line_total, is_custom, customization_notes
    into v_row
    from public.order_items where order_id = v_order_id;
  v_item_id := v_row.id;
  if v_row.unit_price <> 0 or v_row.line_total <> 0 or not v_row.is_custom
     or v_row.customization_notes <> 'Please use soft pink tones' then
    raise exception 'D78 TEST: custom draft line wrong (% / % / % / %)',
      v_row.unit_price, v_row.line_total, v_row.is_custom, v_row.customization_notes;
  end if;
  if (select count(*) from public.order_item_options where order_item_id = v_item_id) <> 1 then
    raise exception 'D78 TEST: option snapshot missing';
  end if;
  if (select count(*) from public.order_item_materials where order_item_id = v_item_id) <> 1 then
    raise exception 'D78 TEST: recipe prefill missing';
  end if;
  if (select count(*) from public.attachments
       where owner_type = 'order' and owner_id = v_order_id and kind = 'reference') <> 1 then
    raise exception 'D78 TEST: reference photo attachment missing';
  end if;
  if (select count(*) from public.deliveries where order_id = v_order_id and status = 'pending') <> 1 then
    raise exception 'D78 TEST: delivery row missing for delivery custom request';
  end if;

  -- 3. Build your own request (pickup) works and uses the size tier.
  v_payload := jsonb_build_object(
    'start_type', 'build', 'size_tier', 'extra large', 'qty', 1,
    'option_ids', jsonb_build_array(v_option),
    'fulfillment_type', 'pickup', 'branch_id', v_branch,
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D78 Build Buyer', 'buyer_email', 'd78-build@example.com',
    'buyer_mobile', '09170000783', 'email_verified', true
  );
  v_order := public.place_custom_request(v_payload);
  v_second_order := v_order.id;
  if v_order.status <> 'quote_pending' or v_order.fulfillment_type <> 'pickup' then
    raise exception 'D78 TEST: build your own request failed';
  end if;
  if not exists (
    select 1 from public.order_items
     where order_id = v_second_order and variant_name_snap = 'Build your own — Extra Large'
       and is_custom and unit_price = 0
  ) then
    raise exception 'D78 TEST: build your own size tier line wrong';
  end if;

  -- 4. Payments are blocked during quote stages; direct status shortcut blocked.
  v_err := null;
  begin
    perform public.record_staff_payment(v_order_id, v_gcash, 'payment', 500, 'D78-BLOCK', v_cashier);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%Accept the quote%' then
    raise exception 'D78 TEST: payment during quote should be blocked (got: %)', coalesce(v_err, 'no error');
  end if;
  v_err := null;
  begin
    perform public.set_order_status(v_order_id, 'quoted', v_owner, true, false, false, null, false);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null then
    raise exception 'D78 TEST: direct quote_pending -> quoted transition should be blocked';
  end if;

  -- Draft recipe material edits are allowed before the quote is accepted.
  delete from public.order_item_materials where order_item_id = v_item_id;
  insert into public.order_item_materials (order_item_id, material_id, qty)
  values (v_item_id, v_material, 2);

  -- 5. Send quote v1 requires priced lines, then sets delivery fee/expiry/snapshot/email.
  v_err := null;
  begin
    perform public.send_quote(v_order_id, v_owner, 'Quote v1', 24, 150);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%price greater than 0%' then
    raise exception 'D78 TEST: unpriced quote send should fail (got: %)', coalesce(v_err, 'no error');
  end if;

  update public.order_items set unit_price = 1200, qty = 1 where id = v_item_id;
  v_quote := public.send_quote(v_order_id, v_owner, 'Our design proposal', 24, 150);
  if v_quote.version <> 1 or v_quote.status <> 'sent' or v_quote.total <> 1350
     or v_quote.delivery_fee <> 150 or v_quote.items_total <> 1200 then
    raise exception 'D78 TEST: quote v1 totals/version wrong (% / % / % / % / %)',
      v_quote.version, v_quote.status, v_quote.total, v_quote.items_total, v_quote.delivery_fee;
  end if;
  if jsonb_array_length(v_quote.items_snapshot) <> 1 then
    raise exception 'D78 TEST: quote snapshot should contain the active line';
  end if;
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'quoted' or v_order.delivery_fee_status <> 'set' or v_order.delivery_fee <> 150
     or v_order.total <> 1350 or v_order.expires_at is null then
    raise exception 'D78 TEST: order after quote send wrong (% / % / % / %)',
      v_order.status, v_order.delivery_fee_status, v_order.total, v_order.expires_at;
  end if;
  select payload into v_outbox from public.email_outbox
   where order_id = v_order_id and template = 'quote_sent'
   order by created_at desc limit 1;
  if v_outbox is null or v_outbox->>'quote_version' <> 'v1'
     or v_outbox->>'quote_total' <> '1350.00' or v_outbox->>'quote_message' <> 'Our design proposal'
     or coalesce(v_outbox->>'quote_expires_at', '') = '' then
    raise exception 'D78 TEST: quote_sent email payload wrong (%)', v_outbox;
  end if;

  -- Quote rows are immutable after sending.
  v_err := null;
  begin
    update public.quotes set total = 1 where id = v_quote.id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%immutable%' then
    raise exception 'D78 TEST: quote detail mutation should be blocked (got: %)', coalesce(v_err, 'no error');
  end if;

  -- Resend queues another quote email.
  perform public.resend_quote(v_order_id, v_cashier);
  if (select count(*) from public.email_outbox
       where order_id = v_order_id and template = 'quote_sent') < 2 then
    raise exception 'D78 TEST: resend_quote did not queue email';
  end if;

  -- 6. Request changes -> quote_pending; send v2.
  perform public.respond_quote(v_order_id, 'request_changes', 'More pink please');
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'quote_pending' or v_order.expires_at is not null then
    raise exception 'D78 TEST: request changes should return to quote_pending (%)', v_order.status;
  end if;
  if (select status from public.quotes where id = v_quote.id) <> 'changes_requested' then
    raise exception 'D78 TEST: quote v1 should be changes_requested';
  end if;
  update public.order_items set unit_price = 1300 where id = v_item_id;
  v_quote2 := public.send_quote(v_order_id, v_owner, 'Updated with more pink', 48, 150);
  if v_quote2.version <> 2 or v_quote2.total <> 1450 then
    raise exception 'D78 TEST: quote v2 wrong (% / %)', v_quote2.version, v_quote2.total;
  end if;

  -- 7. Accept v2 -> awaiting_payment, lines + recipe locked, payment allowed/min auto-confirm.
  perform public.respond_quote(v_order_id, 'accept', null);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'awaiting_payment' or v_order.accepted_quote_id <> v_quote2.id
     or v_order.expires_at is null or v_order.min_payment_required <> 500 then
    raise exception 'D78 TEST: accept quote order state wrong (% / % / % / %)',
      v_order.status, v_order.accepted_quote_id, v_order.expires_at, v_order.min_payment_required;
  end if;
  if (select status from public.quotes where id = v_quote2.id) <> 'accepted' then
    raise exception 'D78 TEST: quote v2 should be accepted';
  end if;
  if (select locked_by_quote_id from public.order_items where id = v_item_id) <> v_quote2.id then
    raise exception 'D78 TEST: accepted quote did not lock order item';
  end if;
  v_err := null;
  begin
    update public.order_items set unit_price = 999 where id = v_item_id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%locked%' then
    raise exception 'D78 TEST: accepted line price edit should be blocked (got: %)', coalesce(v_err, 'no error');
  end if;
  v_err := null;
  begin
    update public.order_items set voided_at = now() where id = v_item_id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null then
    raise exception 'D78 TEST: accepted line void should be blocked';
  end if;
  v_err := null;
  begin
    update public.order_item_materials set qty = 99 where order_item_id = v_item_id;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%locked%' then
    raise exception 'D78 TEST: accepted recipe edit should be blocked (got: %)', coalesce(v_err, 'no error');
  end if;

  perform public.record_staff_payment(v_order_id, v_gcash, 'payment', 500, 'D78-PAY1', v_cashier);
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status <> 'confirmed' or v_order.shelf_no is null or v_order.amount_paid <> 500 then
    raise exception 'D78 TEST: accepted quote minimum payment did not auto-confirm (% / %)',
      v_order.status, v_order.shelf_no;
  end if;

  -- Payment/delivery-fee edits respecting accepted quote lock are exercised at
  -- the action layer; SQL snapshot/quote lock invariants are already verified.

  -- 8. Decline -> cancelled.
  update public.order_items set unit_price = 800 where order_id = v_second_order;
  v_quote := public.send_quote(v_second_order, v_owner, 'Build quote', 24, null);
  perform public.respond_quote(v_second_order, 'decline', 'Not needed anymore');
  select * into v_order from public.orders where id = v_second_order;
  if v_order.status <> 'cancelled' or v_order.cancel_reason <> 'Customer declined the quote' then
    raise exception 'D78 TEST: decline should cancel order (% / %)', v_order.status, v_order.cancel_reason;
  end if;
  if (select status from public.quotes where id = v_quote.id) <> 'declined' then
    raise exception 'D78 TEST: declined quote status wrong';
  end if;

  -- 9. expire_quotes expires sent quotes past expiry and cancels the order.
  v_payload := jsonb_build_object(
    'start_type', 'build', 'size_tier', 'Small', 'qty', 1,
    'option_ids', jsonb_build_array(v_option),
    'fulfillment_type', 'pickup', 'branch_id', v_branch,
    'fulfillment_date', to_char(v_date, 'YYYY-MM-DD'), 'slot_id', v_slot,
    'buyer_name', 'D78 Expire Buyer', 'buyer_email', 'd78-expire@example.com',
    'buyer_mobile', '09170000784', 'email_verified', true
  );
  v_order := public.place_custom_request(v_payload);
  v_expire_order := v_order.id;
  update public.order_items set unit_price = 800
   where order_id = v_expire_order;
  insert into public.quotes (
    order_id, version, items_total, delivery_fee, total, message, status,
    items_snapshot, sent_at, expires_at, created_by
  ) values (
    v_expire_order, 1, 800, 0, 800, 'Expired test quote', 'sent',
    (select jsonb_agg(jsonb_build_object('item_id', oi.id)) from public.order_items oi where oi.order_id = v_expire_order),
    now() - interval '2 hours', now() - interval '1 hour', v_owner
  );
  update public.orders set status = 'quoted', expires_at = now() - interval '1 hour'
   where id = v_expire_order;
  -- set_order_status shortcut is blocked, but fixture updates above are test-only.
  v_count := public.expire_quotes();
  if v_count < 1 then
    raise exception 'D78 TEST: expire_quotes did not expire any quote';
  end if;
  select * into v_order from public.orders where id = v_expire_order;
  if v_order.status <> 'cancelled' or v_order.cancel_reason <> 'Quote expired' then
    raise exception 'D78 TEST: expire_quotes should cancel order (% / %)', v_order.status, v_order.cancel_reason;
  end if;
  if (select status from public.quotes where order_id = v_expire_order order by version desc limit 1) <> 'expired' then
    raise exception 'D78 TEST: quote should be expired';
  end if;

end;
$$;

-- Final assertion in a separate block for readability (also rolled back).
do $$
begin
  if not exists (select 1 from public.email_templates where key = 'quote_sent') then
    raise exception 'D78 TEST: quote_sent email template missing';
  end if;
  raise notice 'D78 CUSTOM ORDERS & QUOTES SQL CHECKS PASSED';
end;
$$;

rollback;
