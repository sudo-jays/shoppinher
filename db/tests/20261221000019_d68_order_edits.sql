-- D-68 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000019_d68_order_edits.sql
--
-- Covers:
--   1. Ready consumes recipe materials + counted add-ons; Ready -> In production
--      reverses both and marks items pending; Ready again consumes exactly once;
--   2. undo_order_item_unit returns the display unit and restores made-to-order
--      recipe materials + cost snapshot;
--   3. remove_order_item soft-voids the line (not delete), restores a fulfilled
--      unit, recalculates totals, and is blocked once the order is Ready;
--   4. voided items are excluded from recalc_order_totals.

begin;

do $$
declare
  v_branch uuid;
  v_cashier uuid;
  v_florist uuid;
  v_matcat uuid;
  v_cat uuid;
  v_rose uuid;
  v_product uuid;
  v_variant uuid;
  v_addon_product uuid;
  v_addon_variant uuid;
  v_order1 uuid;
  v_item_made uuid;
  v_item_counted uuid;
  v_order public.orders%rowtype;
  v_unit1 uuid;
  v_unit2 uuid;
  v_unit public.product_units%rowtype;
  v_order2 uuid;
  v_item2 uuid;
  v_order3 uuid;
  v_item3 uuid;
  v_item public.order_items%rowtype;
  v_rose_qty numeric(12,3);
  v_addon_qty numeric(12,3);
  v_count integer;
  v_bad boolean;
begin
  insert into public.branches (code, name, is_active)
  values ('D68T', 'D68 Test Branch', true)
  returning id into v_branch;

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d68-cashier@test.local', 'D68 Test Cashier', true)
  returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d68-florist@test.local', 'D68 Test Florist', true)
  returning user_id into v_florist;
  insert into public.staff_roles (user_id, role) values (v_florist, 'florist');
  insert into public.staff_branches (user_id, branch_id) values (v_florist, v_branch);

  insert into public.material_categories (name, sort_order)
  values ('D68 Test Materials', 99)
  returning id into v_matcat;
  insert into public.materials (
    category_id, name, stock_unit, purchase_unit, units_per_purchase,
    unit_cost, reorder_level, is_active
  ) values (
    v_matcat, 'D68 Rose', 'stem', 'stem', 1, 40, 5, true
  ) returning id into v_rose;
  insert into public.material_movements (
    branch_id, material_id, type, qty, unit_cost, reason
  ) values (v_branch, v_rose, 'opening', 10, 40, 'D68 opening');

  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('ZX', 'D68 Test Cat', 'd68-test-cat', 99, true)
  returning id into v_cat;

  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos, is_addon
  ) values (
    v_cat, 1, 'D68 Bouquet', 'd68-bouquet', 'active', false, true, false
  ) returning id into v_product;
  insert into public.product_variants (
    product_id, variant_no, sku, name, price, misc_cost, is_active
  ) values (
    v_product, 1, 'ZX-0001-01', 'Standard', 300, 10, true
  ) returning id into v_variant;
  insert into public.recipe_items (variant_id, material_id, quantity)
  values (v_variant, v_rose, 2);

  insert into public.products (
    category_id, product_no, name, slug, status, is_visible_online, is_available_in_pos, is_addon
  ) values (
    v_cat, 2, 'D68 Addon', 'd68-addon', 'active', false, true, true
  ) returning id into v_addon_product;
  insert into public.product_variants (
    product_id, variant_no, sku, name, price, misc_cost, manual_unit_cost, is_active
  ) values (
    v_addon_product, 1, 'ZX-0002-01', 'Standard', 100, 5, 30, true
  ) returning id into v_addon_variant;
  perform public.record_counted_stock_movement(
    v_branch, v_addon_variant, 'produce', 5, 'D68 opening add-ons', v_florist
  );

  -- 1. Order with one made-to-order item + one counted add-on.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date,
    'd68-test-' || gen_random_uuid()::text, now(), v_cashier
  ) returning id into v_order1;

  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode, created_by
  ) values (
    v_order1, v_variant, 'D68 Bouquet', 'Standard', 'ZX-0001-01', 1,
    300, 300, 300, 90, 'made_to_order', v_cashier
  ) returning id into v_item_made;
  insert into public.order_item_materials (order_item_id, material_id, qty)
  values (v_item_made, v_rose, 2);
  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode, created_by
  ) values (
    v_order1, v_addon_variant, 'D68 Addon', 'Standard', 'ZX-0002-01', 2,
    100, 100, 200, 35, 'counted', v_cashier
  ) returning id into v_item_counted;
  perform public.recalc_order_totals(v_order1);

  perform public.set_order_status(v_order1, 'ready', v_cashier, true, true, false);
  select * into v_order from public.orders where id = v_order1;
  if v_order.status <> 'ready' then raise exception 'D68 TEST: order not ready'; end if;
  select coalesce(sum(qty), 0) into v_rose_qty
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_rose_qty <> 8 then raise exception 'D68 TEST: ready expected 8 rose, got %', v_rose_qty; end if;
  select coalesce(sum(qty), 0) into v_addon_qty
    from public.finished_movements
   where branch_id = v_branch and variant_id = v_addon_variant and product_unit_id is null;
  if v_addon_qty <> 3 then raise exception 'D68 TEST: ready expected 3 add-ons, got %', v_addon_qty; end if;
  if (select count(*) from public.order_items where order_id = v_order1 and item_status = 'ready') <> 2 then
    raise exception 'D68 TEST: ready items not marked ready';
  end if;

  -- 2. Undo Ready -> In production reverses materials + counted add-ons.
  perform public.set_order_status(
    v_order1, 'in_production', v_cashier, true, true, false, 'D68 undo ready', false
  );
  select * into v_order from public.orders where id = v_order1;
  if v_order.status <> 'in_production' or v_order.ready_at is not null then
    raise exception 'D68 TEST: ready undo status/ready_at wrong (%, %)',
      v_order.status, v_order.ready_at;
  end if;
  select coalesce(sum(qty), 0) into v_rose_qty
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_rose_qty <> 10 then raise exception 'D68 TEST: undo expected 10 rose, got %', v_rose_qty; end if;
  select coalesce(sum(qty), 0) into v_addon_qty
    from public.finished_movements
   where branch_id = v_branch and variant_id = v_addon_variant and product_unit_id is null;
  if v_addon_qty <> 5 then raise exception 'D68 TEST: undo expected 5 add-ons, got %', v_addon_qty; end if;
  if (select count(*) from public.order_items where order_id = v_order1 and item_status = 'pending') <> 2 then
    raise exception 'D68 TEST: undo items not marked pending';
  end if;
  if not exists (
    select 1 from public.order_events
     where order_id = v_order1 and type = 'status_changed'
       and from_value = 'ready' and to_value = 'in_production'
  ) then
    raise exception 'D68 TEST: undo status event missing';
  end if;

  -- 3. Ready again consumes exactly once (no double consumption).
  perform public.set_order_status(v_order1, 'ready', v_cashier, true, true, false);
  select coalesce(sum(qty), 0) into v_rose_qty
    from public.material_movements
   where branch_id = v_branch and material_id = v_rose;
  if v_rose_qty <> 8 then raise exception 'D68 TEST: re-ready expected 8 rose, got %', v_rose_qty; end if;
  select coalesce(sum(qty), 0) into v_addon_qty
    from public.finished_movements
   where branch_id = v_branch and variant_id = v_addon_variant and product_unit_id is null;
  if v_addon_qty <> 3 then raise exception 'D68 TEST: re-ready expected 3 add-ons, got %', v_addon_qty; end if;

  -- 4. Unit fulfillment undo + remove item restores unit and materials.
  insert into public.product_units (
    unit_code, variant_id, branch_id, status, unit_cost, produced_by, created_by
  ) values (
    'PU-D68-0001', v_variant, v_branch, 'in_stock', 100, v_florist, v_florist
  ) returning id into v_unit1;

  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date,
    'd68-test-' || gen_random_uuid()::text, now(), v_cashier
  ) returning id into v_order2;

  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode,
    product_unit_id, item_status, created_by
  ) values (
    v_order2, v_variant, 'D68 Bouquet', 'Standard', 'ZX-0001-01', 1,
    300, 300, 300, 100, 'from_unit', v_unit1, 'ready', v_cashier
  ) returning id into v_item2;
  update public.product_units set status = 'sold', sold_order_item_id = v_item2 where id = v_unit1;
  insert into public.finished_movements (
    branch_id, variant_id, product_unit_id, type, qty, unit_cost, ref_type, ref_id, created_by
  ) values (v_branch, v_variant, v_unit1, 'sold', -1, 100, 'order_item', v_item2, v_cashier);
  perform public.recalc_order_totals(v_order2);

  perform public.undo_order_item_unit(v_order2, v_item2, v_cashier);
  select * into v_unit from public.product_units where id = v_unit1;
  if v_unit.status <> 'in_stock' or v_unit.sold_order_item_id is not null then
    raise exception 'D68 TEST: undo unit did not return unit to stock';
  end if;
  select * into v_item from public.order_items where id = v_item2;
  if v_item.fulfillment_mode <> 'made_to_order' or v_item.item_status <> 'pending'
     or v_item.product_unit_id is not null or v_item.unit_cost_snap <> 90 then
    raise exception 'D68 TEST: undo unit item snapshot wrong (%, %, %, %)',
      v_item.fulfillment_mode, v_item.item_status, v_item.product_unit_id, v_item.unit_cost_snap;
  end if;
  select count(*) into v_count from public.order_item_materials
   where order_item_id = v_item2 and material_id = v_rose and qty = 2;
  if v_count <> 1 then raise exception 'D68 TEST: undo unit did not restore recipe materials'; end if;
  if not exists (
    select 1 from public.finished_movements
     where ref_type = 'order_item' and ref_id = v_item2 and type = 'returned' and qty = 1
  ) then
    raise exception 'D68 TEST: undo unit return ledger row missing';
  end if;

  -- Remove the (now made-to-order) item: soft void + totals recalculated.
  perform public.remove_order_item(v_order2, v_item2, 'D68 remove test', v_cashier);
  select * into v_item from public.order_items where id = v_item2;
  if v_item.voided_at is null or v_item.voided_by is distinct from v_cashier then
    raise exception 'D68 TEST: removed item was not soft-voided';
  end if;
  select * into v_order from public.orders where id = v_order2;
  if v_order.subtotal <> 0 or v_order.total <> 0 then
    raise exception 'D68 TEST: voided item still counted in totals (%, %)',
      v_order.subtotal, v_order.total;
  end if;
  if not exists (
    select 1 from public.order_events where order_id = v_order2 and type = 'item_removed'
  ) then
    raise exception 'D68 TEST: item_removed event missing';
  end if;

  -- 5. Removing a from_unit item directly restores its unit; blocked once Ready.
  insert into public.product_units (
    unit_code, variant_id, branch_id, status, unit_cost, produced_by, created_by
  ) values (
    'PU-D68-0002', v_variant, v_branch, 'in_stock', 100, v_florist, v_florist
  ) returning id into v_unit2;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date,
    'd68-test-' || gen_random_uuid()::text, now(), v_cashier
  ) returning id into v_order3;
  insert into public.order_items (
    order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, fulfillment_mode,
    product_unit_id, item_status, created_by
  ) values (
    v_order3, v_variant, 'D68 Bouquet', 'Standard', 'ZX-0001-01', 1,
    300, 300, 300, 100, 'from_unit', v_unit2, 'ready', v_cashier
  ) returning id into v_item3;
  update public.product_units set status = 'sold', sold_order_item_id = v_item3 where id = v_unit2;
  insert into public.finished_movements (
    branch_id, variant_id, product_unit_id, type, qty, unit_cost, ref_type, ref_id, created_by
  ) values (v_branch, v_variant, v_unit2, 'sold', -1, 100, 'order_item', v_item3, v_cashier);
  perform public.recalc_order_totals(v_order3);
  perform public.remove_order_item(v_order3, v_item3, null, v_cashier);
  select * into v_unit from public.product_units where id = v_unit2;
  if v_unit.status <> 'in_stock' or v_unit.sold_order_item_id is not null then
    raise exception 'D68 TEST: removing from_unit item did not restore unit';
  end if;
  select * into v_order from public.orders where id = v_order3;
  if v_order.total <> 0 then raise exception 'D68 TEST: remove from_unit total not 0'; end if;

  -- Remove is blocked once order is Ready; undo Ready first.
  v_bad := false;
  begin
    perform public.remove_order_item(v_order1, v_item_made, 'blocked test', v_cashier);
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D68 TEST: item removal allowed on Ready order'; end if;

  raise notice 'D-68 ORDER EDITS/READY UNDO SQL CHECKS PASSED';
end
$$;

rollback;
