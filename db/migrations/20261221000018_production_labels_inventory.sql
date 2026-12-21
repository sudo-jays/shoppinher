-- Post-D-64 production/label/inventory root-cause fixes (D-65):
--   * generic SKU label assignment consumes recipe materials and checks branch
--     on-hand exactly like make-for-display (no free inventory);
--   * produce_units/assign_sku_label enforce branch staff authorization;
--   * counted add-on stock receives/produces/wastes/adjusts through the
--     finished_movements ledger, and sales/orders deduct counted add-ons;
--   * order material consumption checks branch on-hand before going negative;
--   * one assigned generic label per product unit.

create unique index if not exists sku_labels_product_unit_unique
  on public.sku_labels (product_unit_id)
  where product_unit_id is not null;

-- ---------------------------------------------------------------------------
-- Shared recipe consumption for serialized production
-- ---------------------------------------------------------------------------

create or replace function public.consume_recipe_for_production(
  p_branch_id uuid,
  p_variant_id uuid,
  p_qty integer,
  p_actor uuid,
  p_ref_type text,
  p_ref_id uuid,
  p_reason text
) returns numeric(12,2)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_variant record;
  v_recipe record;
  v_on_hand numeric(12,3);
  v_needed numeric(12,3);
  v_unit_cost numeric(12,2) := 0;
begin
  if p_qty is null or p_qty < 1 then
    raise exception 'Quantity must be at least 1';
  end if;

  select v.id, v.misc_cost
    into v_variant
    from public.product_variants v
   where v.id = p_variant_id;
  if not found then
    raise exception 'Variant not found';
  end if;

  for v_recipe in
    select ri.material_id, ri.quantity, m.name, m.stock_unit, m.unit_cost
      from public.recipe_items ri
      join public.materials m on m.id = ri.material_id
     where ri.variant_id = p_variant_id
     order by m.name
  loop
    v_needed := round(v_recipe.quantity * p_qty, 3);
    select coalesce(sum(qty), 0)
      into v_on_hand
      from public.material_movements
     where branch_id = p_branch_id and material_id = v_recipe.material_id;
    if v_on_hand < v_needed then
      raise exception 'Not enough % on hand: need % %, have % %',
        v_recipe.name,
        v_needed,
        v_recipe.stock_unit,
        v_on_hand,
        v_recipe.stock_unit;
    end if;
    v_unit_cost := v_unit_cost + v_recipe.quantity * v_recipe.unit_cost;

    insert into public.material_movements (
      branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
    ) values (
      p_branch_id, v_recipe.material_id, 'consumption', -v_needed, v_recipe.unit_cost,
      p_ref_type, p_ref_id, p_reason, p_actor
    );
  end loop;

  return round(v_unit_cost + coalesce(v_variant.misc_cost, 0), 2);
end;
$$;

-- ---------------------------------------------------------------------------
-- Replace produce_units: branch staff authorization + shared consumption
-- ---------------------------------------------------------------------------

create or replace function public.produce_units(
  p_branch_id uuid,
  p_variant_id uuid,
  p_qty integer,
  p_actor uuid,
  p_batch_id uuid
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_variant record;
  v_unit_cost numeric(12,2);
  v_unit_code text;
  v_unit_id uuid;
  v_count integer := 0;
begin
  if p_qty is null or p_qty < 1 or p_qty > 200 then
    raise exception 'Quantity must be between 1 and 200';
  end if;

  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Branch not found or inactive';
  end if;
  if not public.staff_has_branch_role(
    p_actor, p_branch_id, array['owner', 'cashier', 'florist']
  ) then
    raise exception 'Only branch staff can make display units';
  end if;

  select v.id, v.name, v.misc_cost, v.is_active, p.name as product_name,
         p.is_addon, p.status
    into v_variant
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.id = p_variant_id
   for update of v;
  if not found then
    raise exception 'Variant not found';
  end if;
  if not v_variant.is_active or v_variant.status <> 'active' then
    raise exception 'Variant/product is not active';
  end if;
  if v_variant.is_addon then
    raise exception 'Add-on products use counted stock, not display units';
  end if;
  if not exists (select 1 from public.recipe_items where variant_id = p_variant_id) then
    raise exception 'Add recipe materials to this variant before making display units';
  end if;

  v_unit_cost := public.consume_recipe_for_production(
    p_branch_id, p_variant_id, p_qty, p_actor,
    'unit_batch', p_batch_id, 'Made display units'
  );

  for i in 1..p_qty loop
    select public.next_code('PU', null, 'PU', 4) into v_unit_code;
    insert into public.product_units (
      unit_code, variant_id, branch_id, status, unit_cost,
      produced_by, created_by, production_batch_id
    ) values (
      v_unit_code, p_variant_id, p_branch_id, 'in_stock', v_unit_cost,
      p_actor, p_actor, p_batch_id
    ) returning id into v_unit_id;
    insert into public.finished_movements (
      branch_id, variant_id, product_unit_id, type, qty, unit_cost,
      ref_type, ref_id, created_by
    ) values (
      p_branch_id, p_variant_id, v_unit_id, 'produced', 1, v_unit_cost,
      'unit_batch', p_batch_id, p_actor
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Generic tracked SKU label = produce one serialized unit (consumes recipe)
-- ---------------------------------------------------------------------------

create or replace function public.assign_sku_label_production(
  p_code text,
  p_variant_id uuid,
  p_branch_id uuid,
  p_actor uuid
) returns table (unit_id uuid, unit_code text, unit_cost numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_label public.sku_labels%rowtype;
  v_variant record;
  v_unit_cost numeric(12,2);
  v_unit_id uuid;
  v_unit_code text;
  v_batch_id uuid;
  v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Branch not found or inactive';
  end if;
  if not public.staff_has_branch_role(
    p_actor, p_branch_id, array['owner', 'cashier', 'florist']
  ) then
    raise exception 'Only branch staff can assign production labels';
  end if;

  select * into v_label
    from public.sku_labels
   where code = v_code
   for update;
  if not found then
    raise exception 'Label not found';
  end if;
  if v_label.status = 'assigned' then
    raise exception 'This label is already assigned';
  end if;
  if v_label.status = 'void' then
    raise exception 'This label is void';
  end if;
  if v_label.branch_id is not null and v_label.branch_id <> p_branch_id then
    raise exception 'This label belongs to another branch';
  end if;

  select v.id, v.name, v.is_active, p.name as product_name, p.status,
         p.is_addon
    into v_variant
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.id = p_variant_id
   for update of v;
  if not found then
    raise exception 'Variant not found';
  end if;
  if not v_variant.is_active or v_variant.status <> 'active' then
    raise exception 'Variant/product is not active';
  end if;
  if v_variant.is_addon then
    raise exception 'Add-on products use counted stock, not serialized labels';
  end if;
  if not exists (select 1 from public.recipe_items where variant_id = p_variant_id) then
    raise exception 'Add recipe materials to this variant before assigning a production label';
  end if;

  v_batch_id := coalesce(v_label.batch_id, gen_random_uuid());
  v_unit_cost := public.consume_recipe_for_production(
    p_branch_id, p_variant_id, 1, p_actor,
    'sku_label', v_label.id, 'Finished product (generic label)'
  );

  select public.next_code('PU', null, 'PU', 4) into v_unit_code;
  insert into public.product_units (
    unit_code, variant_id, branch_id, status, unit_cost,
    produced_by, created_by, production_batch_id
  ) values (
    v_unit_code, p_variant_id, p_branch_id, 'in_stock', v_unit_cost,
    p_actor, p_actor, v_batch_id
  ) returning id into v_unit_id;

  insert into public.finished_movements (
    branch_id, variant_id, product_unit_id, type, qty, unit_cost,
    ref_type, ref_id, reason, created_by
  ) values (
    p_branch_id, p_variant_id, v_unit_id, 'produced', 1, v_unit_cost,
    'sku_label', v_label.id, 'Finished product from generic label', p_actor
  );

  update public.sku_labels set
    status = 'assigned',
    variant_id = p_variant_id,
    product_unit_id = v_unit_id,
    branch_id = p_branch_id,
    assigned_at = now(),
    assigned_by = p_actor
  where id = v_label.id;

  unit_id := v_unit_id;
  unit_code := v_unit_code;
  unit_cost := v_unit_cost;
  return next;
end;
$$;

-- ---------------------------------------------------------------------------
-- Counted add-on stock ledger (FR-INV-07)
-- ---------------------------------------------------------------------------

create or replace function public.record_counted_stock_movement(
  p_branch_id uuid,
  p_variant_id uuid,
  p_type text,
  p_qty numeric,
  p_reason text,
  p_actor uuid
) returns numeric(12,3)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_variant record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_move_type text;
  v_delta numeric(12,3);
  v_on_hand numeric(12,3);
  v_new_hand numeric(12,3);
  v_unit_cost numeric(12,2);
begin
  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Branch not found or inactive';
  end if;
  if not public.staff_has_branch_role(
    p_actor, p_branch_id, array['owner', 'cashier', 'florist']
  ) then
    raise exception 'Only branch staff can record counted stock';
  end if;

  select v.id, v.name, v.is_active, v.manual_unit_cost, v.misc_cost,
         p.name as product_name, p.is_addon, p.status as product_status
    into v_variant
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.id = p_variant_id
   for update of v;
  if not found then
    raise exception 'Variant not found';
  end if;
  if not v_variant.is_active or v_variant.product_status <> 'active' then
    raise exception 'Variant/product is not active';
  end if;
  if not v_variant.is_addon then
    raise exception 'Counted stock applies to add-on products only';
  end if;

  if p_qty is null or p_qty = 0 then
    raise exception 'Enter a quantity (not zero)';
  end if;

  if v_type = 'receive' then
    v_move_type := 'received';
    v_delta := abs(p_qty);
  elsif v_type = 'produce' then
    v_move_type := 'produced';
    v_delta := abs(p_qty);
  elsif v_type = 'waste' then
    v_move_type := 'wasted';
    v_delta := -abs(p_qty);
    if v_reason is null then
      raise exception 'Enter a reason for wastage';
    end if;
  elsif v_type = 'return' then
    v_move_type := 'returned';
    v_delta := abs(p_qty);
  elsif v_type = 'adjust' then
    v_move_type := 'adjusted';
    v_delta := p_qty;
    if v_reason is null then
      raise exception 'Enter a reason for the adjustment';
    end if;
  else
    raise exception 'Invalid counted stock movement type';
  end if;

  select coalesce(sum(qty), 0)
    into v_on_hand
    from public.finished_movements
   where branch_id = p_branch_id
     and variant_id = p_variant_id
     and product_unit_id is null;

  v_new_hand := round(v_on_hand + v_delta, 3);
  if v_new_hand < 0 then
    raise exception 'Not enough counted stock on hand: have %, change %',
      v_on_hand, v_delta;
  end if;

  v_unit_cost := round(
    coalesce(v_variant.manual_unit_cost, 0) + coalesce(v_variant.misc_cost, 0), 2
  );

  insert into public.finished_movements (
    branch_id, variant_id, product_unit_id, type, qty, unit_cost,
    ref_type, reason, created_by
  ) values (
    p_branch_id, p_variant_id, null, v_move_type, v_delta, v_unit_cost,
    'counted_stock', v_reason, p_actor
  );

  return v_new_hand;
end;
$$;

-- ---------------------------------------------------------------------------
-- Replace consume_order_materials: on-hand checks + counted add-on deduction
-- ---------------------------------------------------------------------------

create or replace function public.consume_order_materials(p_order_id uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_mat record;
  v_on_hand numeric(12,3);
  v_counted_on_hand numeric(12,3);
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order not found';
  end if;

  for v_item in
    select oi.id
      from public.order_items oi
     where oi.order_id = p_order_id and oi.fulfillment_mode = 'made_to_order'
  loop
    -- Idempotent: consume each item's materials once.
    if exists (
      select 1 from public.material_movements
       where ref_type = 'order_item' and ref_id = v_item.id and type = 'consumption'
    ) then
      update public.order_items set item_status = 'ready'
       where id = v_item.id and item_status <> 'ready';
      continue;
    end if;

    for v_mat in
      select oim.material_id, oim.qty, m.name, m.stock_unit, m.unit_cost
        from public.order_item_materials oim
        join public.materials m on m.id = oim.material_id
       where oim.order_item_id = v_item.id and oim.qty > 0
       order by m.name
    loop
      select coalesce(sum(qty), 0)
        into v_on_hand
        from public.material_movements
       where branch_id = v_order.branch_id and material_id = v_mat.material_id;
      if v_on_hand < v_mat.qty then
        raise exception 'Not enough % on hand for order %: need % %, have % %',
          v_mat.name, v_order.order_no, v_mat.qty, v_mat.stock_unit,
          v_on_hand, v_mat.stock_unit;
      end if;

      insert into public.material_movements (
        branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
      ) values (
        v_order.branch_id, v_mat.material_id, 'consumption', -v_mat.qty, v_mat.unit_cost,
        'order_item', v_item.id, 'Consumed when order item became Ready', p_actor
      );
    end loop;

    update public.order_items set item_status = 'ready' where id = v_item.id;
  end loop;

  -- Counted add-ons (FR-INV-07): deduct from the branch's counted stock once.
  for v_item in
    select oi.id, oi.variant_id, oi.qty, oi.unit_cost_snap
      from public.order_items oi
     where oi.order_id = p_order_id and oi.fulfillment_mode = 'counted'
  loop
    if v_item.variant_id is null then
      continue;
    end if;

    if exists (
      select 1 from public.finished_movements
       where ref_type = 'order_item' and ref_id = v_item.id and type = 'sold'
         and product_unit_id is null
    ) then
      update public.order_items set item_status = 'ready'
       where id = v_item.id and item_status <> 'ready';
      continue;
    end if;

    select coalesce(sum(qty), 0)
      into v_counted_on_hand
      from public.finished_movements
     where branch_id = v_order.branch_id
       and variant_id = v_item.variant_id
       and product_unit_id is null;
    if v_counted_on_hand < v_item.qty then
      raise exception 'Not enough counted add-on stock for order %: need %, have %',
        v_order.order_no, v_item.qty, v_counted_on_hand;
    end if;

    insert into public.finished_movements (
      branch_id, variant_id, product_unit_id, type, qty, unit_cost,
      ref_type, ref_id, reason, created_by
    ) values (
      v_order.branch_id, v_item.variant_id, null, 'sold', -v_item.qty,
      coalesce(v_item.unit_cost_snap, 0), 'order_item', v_item.id,
      'Counted add-on fulfilled on order', p_actor
    );

    update public.order_items set item_status = 'ready' where id = v_item.id;
  end loop;
end;
$$;
