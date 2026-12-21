-- D-65 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000018_d65_production_inventory.sql
--
-- Covers production/label/inventory root-cause fixes:
--   1. produce_units authorization, material stock guard, recipe consumption, unit cost;
--   2. generic SKU label assignment consumes recipe + creates/links unit, rejects add-ons,
--      duplicate labels and insufficient material stock without side effects;
--   3. counted add-on stock ledger (produce/receive/waste/adjust, no negative stock);
--   4. order consumption checks material/counted stock and is idempotent.

begin;

do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_cashier uuid;
  v_florist uuid;
  v_category uuid;
  v_rose uuid;
  v_product uuid;
  v_variant_a uuid;
  v_variant_c uuid;
  v_product_addon uuid;
  v_variant_b uuid;
  v_batch uuid := gen_random_uuid();
  v_label1 text;
  v_label2 text;
  v_unit_code text;
  v_label public.sku_labels%rowtype;
  v_count integer;
  v_on_hand numeric(12,3);
  v_cost numeric(12,2);
  v_order uuid;
  v_order_item uuid;
  v_order_item2 uuid;
  v_bad boolean;
begin
  insert into public.branches (code, name, is_active)
  values ('D65T', 'D65 Test Branch', true)
  returning id into v_branch;

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d65-owner@test.local', 'D65 Test Owner', true)
  returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d65-cashier@test.local', 'D65 Test Cashier', true)
  returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d65-florist@test.local', 'D65 Test Florist', true)
  returning user_id into v_florist;
  insert into public.staff_roles (user_id, role) values (v_florist, 'florist');
  insert into public.staff_branches (user_id, branch_id) values (v_florist, v_branch);

  insert into public.material_categories (name, sort_order)
  values ('D65 Test Materials', 99)
  returning id into v_category;

  insert into public.materials (
    category_id, name, stock_unit, purchase_unit, units_per_purchase,
    unit_cost, reorder_level, is_active
  ) values (
    v_category, 'D65 Rose', 'stem', 'bunch', 10, 50, 5, true
  ) returning id into v_rose;

  insert into public.material_movements (
    branch_id, material_id, type, qty, unit_cost, reason
  ) values (v_branch, v_rose, 'opening', 10, 50, 'D65 test opening');

  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('DG', 'D65 Test Cat', 'd65-test-cat', 99, true)
  returning id into v_category;

  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online,
    is_available_in_pos, is_addon
  ) values (
    v_category, 1, 'D65 Bouquet', 'd65-bouquet', 'active', false, true, false
  ) returning id into v_product;

  insert into public.product_variants (
    product_id, variant_no, sku, name, price, misc_cost, is_active
  ) values (
    v_product, 1, 'DG-0001-01', 'Standard', 300, 10, true
  ) returning id into v_variant_a;

  insert into public.product_variants (
    product_id, variant_no, sku, name, price, misc_cost, is_active
  ) values (
    v_product, 2, 'DG-0001-02', 'Large', 600, 10, true
  ) returning id into v_variant_c;

  insert into public.recipe_items (variant_id, material_id, quantity)
  values (v_variant_a, v_rose, 2), (v_variant_c, v_rose, 7);

  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online,
    is_available_in_pos, is_addon
  ) values (
    v_category, 2, 'D65 Addon', 'd65-addon', 'active', false, true, true
  ) returning id into v_product_addon;

  insert into public.product_variants (
    product_id, variant_no, sku, name, price, misc_cost, manual_unit_cost, is_active
  ) values (
    v_product_addon, 1, 'DG-0002-01', 'Standard', 100, 5, 30, true
  ) returning id into v_variant_b;

  -- 1. produce_units: authorization, insufficient stock guard, consumption.
  v_bad := false;
  begin
    perform public.produce_units(v_branch, v_variant_a, 1, gen_random_uuid(), v_batch);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then
    raise exception 'D65 TEST: unassigned actor was allowed to produce units';
  end if;

  v_bad := false;
  begin
    perform public.produce_units(v_branch, v_variant_a, 20, v_florist, v_batch);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then
    raise exception 'D65 TEST: insufficient material production was allowed';
  end if;
  select coalesce(sum(qty), 0) into v_on_hand
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_on_hand <> 10 then
    raise exception 'D65 TEST: failed production changed material stock to %', v_on_hand;
  end if;

  if public.produce_units(v_branch, v_variant_a, 1, v_florist, v_batch) <> 1 then
    raise exception 'D65 TEST: produce_units did not create 1 unit';
  end if;
  select coalesce(sum(qty), 0) into v_on_hand
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_on_hand <> 8 then
    raise exception 'D65 TEST: produce_units expected 8 rose, got %', v_on_hand;
  end if;
  select unit_cost into v_cost
    from public.product_units
   where branch_id = v_branch and variant_id = v_variant_a;
  if v_cost <> 110 then
    raise exception 'D65 TEST: expected unit cost 110, got %', v_cost;
  end if;

  -- 2. Generic label assignment consumes recipe and creates/links unit.
  select public.next_code('SL', null, 'SL', 4) into v_label1;
  select public.next_code('SL', null, 'SL', 4) into v_label2;
  insert into public.sku_labels (code, batch_id, status, created_by)
  values (v_label1, v_batch, 'unassigned', v_florist),
         (v_label2, v_batch, 'unassigned', v_florist);

  select unit_code, unit_cost into v_unit_code, v_cost
    from public.assign_sku_label_production(v_label1, v_variant_a, v_branch, v_florist);
  if v_unit_code is null or v_cost <> 110 then
    raise exception 'D65 TEST: label production returned wrong unit/cost (%, %)',
      v_unit_code, v_cost;
  end if;
  select * into v_label from public.sku_labels where code = v_label1;
  if v_label.status <> 'assigned' or v_label.variant_id <> v_variant_a
     or v_label.product_unit_id is null or v_label.branch_id <> v_branch then
    raise exception 'D65 TEST: label was not linked to unit correctly';
  end if;
  select coalesce(sum(qty), 0) into v_on_hand
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_on_hand <> 6 then
    raise exception 'D65 TEST: label assignment expected 6 rose, got %', v_on_hand;
  end if;
  select count(*) into v_count
    from public.product_units
   where branch_id = v_branch and variant_id = v_variant_a;
  if v_count <> 2 then
    raise exception 'D65 TEST: expected 2 units after label assignment, got %', v_count;
  end if;

  -- Duplicate label rejected.
  v_bad := false;
  begin
    perform * from public.assign_sku_label_production(v_label1, v_variant_a, v_branch, v_florist);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: duplicate label assignment allowed'; end if;

  -- Add-on variant rejected for serialized labels.
  v_bad := false;
  begin
    perform * from public.assign_sku_label_production(v_label2, v_variant_b, v_branch, v_florist);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: add-on label assignment allowed'; end if;

  -- Insufficient materials rejected with no side effects.
  v_bad := false;
  begin
    perform * from public.assign_sku_label_production(v_label2, v_variant_c, v_branch, v_florist);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: insufficient-material label assignment allowed'; end if;
  select * into v_label from public.sku_labels where code = v_label2;
  if v_label.status <> 'unassigned' or v_label.product_unit_id is not null then
    raise exception 'D65 TEST: failed label assignment left side effects';
  end if;
  select coalesce(sum(qty), 0) into v_on_hand
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_on_hand <> 6 then
    raise exception 'D65 TEST: failed label assignment changed stock to %', v_on_hand;
  end if;

  -- 3. Counted add-on stock ledger.
  if public.record_counted_stock_movement(
    v_branch, v_variant_b, 'produce', 5, 'Made five add-ons', v_florist
  ) <> 5 then
    raise exception 'D65 TEST: counted produce expected 5 on hand';
  end if;
  perform public.record_counted_stock_movement(
    v_branch, v_variant_b, 'receive', 2, null, v_cashier
  );
  perform public.record_counted_stock_movement(
    v_branch, v_variant_b, 'waste', 3, 'Damaged', v_florist
  );
  if public.record_counted_stock_movement(
    v_branch, v_variant_b, 'adjust', -1, 'Count correction', v_owner
  ) <> 3 then
    raise exception 'D65 TEST: counted adjust expected 3 on hand';
  end if;

  v_bad := false;
  begin
    perform public.record_counted_stock_movement(
      v_branch, v_variant_b, 'waste', 10, 'Too much', v_florist
    );
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: negative counted stock allowed'; end if;

  v_bad := false;
  begin
    perform public.record_counted_stock_movement(
      v_branch, v_variant_b, 'waste', 1, '   ', v_florist
    );
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: counted wastage without reason allowed'; end if;

  v_bad := false;
  begin
    perform public.record_counted_stock_movement(
      v_branch, v_variant_a, 'produce', 1, null, v_florist
    );
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: counted stock allowed on non-addon'; end if;

  -- 4. Order consumption checks stock and deducts both materials and counted add-ons.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date,
    'd65-test-' || gen_random_uuid()::text, now(), v_cashier
  ) returning id into v_order;

  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode, created_by
  ) values (
    v_order, v_variant_a, 'D65 Bouquet', 'Standard', 'DG-0001-01', 1,
    300, 300, 300, 110, 'made_to_order', v_cashier
  ) returning id into v_order_item;
  insert into public.order_item_materials (order_item_id, material_id, qty)
  values (v_order_item, v_rose, 2);
  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode, created_by
  ) values (
    v_order, v_variant_b, 'D65 Addon', 'Standard', 'DG-0002-01', 2,
    100, 100, 200, 35, 'counted', v_cashier
  ) returning id into v_order_item2;

  perform public.consume_order_materials(v_order, v_cashier);
  select coalesce(sum(qty), 0) into v_on_hand
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_on_hand <> 4 then
    raise exception 'D65 TEST: order consumption expected 4 rose, got %', v_on_hand;
  end if;
  if (select coalesce(sum(qty), 0) from public.finished_movements
       where branch_id = v_branch and variant_id = v_variant_b and product_unit_id is null) <> 1 then
    raise exception 'D65 TEST: order consumption expected 1 counted add-on on hand';
  end if;
  if (select count(*) from public.order_items
       where order_id = v_order and item_status = 'ready') <> 2 then
    raise exception 'D65 TEST: order consumption did not mark both items ready';
  end if;

  -- Idempotent: second call must not deduct again.
  perform public.consume_order_materials(v_order, v_cashier);
  select coalesce(sum(qty), 0) into v_on_hand
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_on_hand <> 4 then
    raise exception 'D65 TEST: duplicate consumption changed rose stock to %', v_on_hand;
  end if;

  -- Insufficient material rejected.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date,
    'd65-test-' || gen_random_uuid()::text, now(), v_cashier
  ) returning id into v_order;
  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode, created_by
  ) values (
    v_order, v_variant_a, 'D65 Bouquet', 'Standard', 'DG-0001-01', 1,
    300, 300, 300, 110, 'made_to_order', v_cashier
  ) returning id into v_order_item;
  insert into public.order_item_materials (order_item_id, material_id, qty)
  values (v_order_item, v_rose, 20);
  v_bad := false;
  begin
    perform public.consume_order_materials(v_order, v_cashier);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: order consumed beyond material stock'; end if;

  -- Insufficient counted add-on rejected.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date,
    'd65-test-' || gen_random_uuid()::text, now(), v_cashier
  ) returning id into v_order;
  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode, created_by
  ) values (
    v_order, v_variant_b, 'D65 Addon', 'Standard', 'DG-0002-01', 5,
    100, 100, 500, 35, 'counted', v_cashier
  );
  v_bad := false;
  begin
    perform public.consume_order_materials(v_order, v_cashier);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D65 TEST: order consumed beyond counted add-on stock'; end if;

  raise notice 'D-65 PRODUCTION/LABEL/INVENTORY SQL CHECKS PASSED';
end
$$;

rollback;
