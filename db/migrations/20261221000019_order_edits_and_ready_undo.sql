-- D-68: editable orders before Ready/completion + reversible Ready.
--   * order_items soft-removal columns (voided_at/by/reason) so lines are never deleted;
--   * recalc_order_totals excludes voided items;
--   * consume_order_materials works per item_status and checks stock, supporting
--     repeated Ready -> In production -> Ready cycles without double consumption;
--   * set_order_status allows Ready -> In production and reverses recipe/counted
--     add-on consumption atomically;
--   * remove_order_item restores a fulfilled unit (if any) and soft-voids the line;
--   * undo_order_item_unit reverts a from_unit line back to made-to-order.

alter table public.order_items
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.staff_profiles(user_id) on delete set null,
  add column if not exists void_reason text;

create index if not exists order_items_active_order_idx
  on public.order_items (order_id, created_at)
  where voided_at is null;

create or replace function public.recalc_order_totals(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_subtotal numeric(12,2);
  v_total numeric(12,2);
  v_paid numeric(12,2);
  v_refunds numeric(12,2);
  v_rider_due numeric(12,2);
  v_customer_paid numeric(12,2);
  v_status text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  select coalesce(sum(line_total), 0) into v_subtotal
    from public.order_items
   where order_id = p_order_id and voided_at is null;

  v_total := v_subtotal - v_order.discount_total
    + case when v_order.delivery_fee_status = 'set' then v_order.delivery_fee else 0 end
    + v_order.other_charges;
  if v_total < 0 then v_total := 0; end if;

  select coalesce(sum(case when kind = 'payment' then amount else 0 end), 0),
         coalesce(sum(case when kind = 'refund' then amount else 0 end), 0)
    into v_paid, v_refunds
    from public.payments
    where order_id = p_order_id and status = 'verified';

  v_paid := v_paid - v_refunds;
  v_rider_due := greatest(coalesce(v_order.rider_collect_due, 0), 0);
  v_customer_paid := v_paid + v_rider_due;

  if v_rider_due > 0 and v_customer_paid >= v_total then
    v_status := 'to_collect_from_rider';
  elsif v_total > 0 and v_customer_paid <= 0 then
    v_status := case when v_refunds > 0 then 'refunded' else 'unpaid' end;
  elsif v_customer_paid < v_total then
    v_status := 'partially_paid';
  elsif v_customer_paid = v_total then
    v_status := 'paid';
  else
    v_status := 'overpaid';
  end if;

  update public.orders set
    subtotal = v_subtotal,
    total = v_total,
    amount_paid = v_paid,
    balance = v_total - v_customer_paid,
    rider_collect_due = v_rider_due,
    payment_status = v_status
  where id = p_order_id
  returning * into v_order;

  update public.deliveries
     set cod_amount = greatest(v_order.balance, 0)
   where order_id = p_order_id
     and status in ('pending', 'assigned', 'out_for_delivery');

  return v_order;
end;
$$;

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
     where oi.order_id = p_order_id
       and oi.voided_at is null
       and oi.fulfillment_mode = 'made_to_order'
  loop
    if (select item_status from public.order_items where id = v_item.id) = 'ready' then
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

  for v_item in
    select oi.id, oi.variant_id, oi.qty, oi.unit_cost_snap, oi.item_status
      from public.order_items oi
     where oi.order_id = p_order_id
       and oi.voided_at is null
       and oi.fulfillment_mode = 'counted'
  loop
    if v_item.item_status = 'ready' then
      continue;
    end if;
    if v_item.variant_id is null then
      update public.order_items set item_status = 'ready' where id = v_item.id;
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

create or replace function public.reverse_order_consumption(
  p_order_id uuid,
  p_actor uuid,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_mat record;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Ready undone');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  for v_item in
    select oi.id
      from public.order_items oi
     where oi.order_id = p_order_id
       and oi.voided_at is null
       and oi.fulfillment_mode = 'made_to_order'
       and oi.item_status = 'ready'
  loop
    for v_mat in
      select oim.material_id, oim.qty, m.unit_cost
        from public.order_item_materials oim
        join public.materials m on m.id = oim.material_id
       where oim.order_item_id = v_item.id and oim.qty > 0
    loop
      insert into public.material_movements (
        branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
      ) values (
        v_order.branch_id, v_mat.material_id, 'return', v_mat.qty, v_mat.unit_cost,
        'order_item', v_item.id, 'Reversed: ' || v_reason, p_actor
      );
    end loop;
    update public.order_items set item_status = 'pending' where id = v_item.id;
  end loop;

  for v_item in
    select oi.id, oi.variant_id, oi.qty, oi.unit_cost_snap
      from public.order_items oi
     where oi.order_id = p_order_id
       and oi.voided_at is null
       and oi.fulfillment_mode = 'counted'
       and oi.item_status = 'ready'
  loop
    if v_item.variant_id is not null then
      insert into public.finished_movements (
        branch_id, variant_id, product_unit_id, type, qty, unit_cost,
        ref_type, ref_id, reason, created_by
      ) values (
        v_order.branch_id, v_item.variant_id, null, 'returned', v_item.qty,
        coalesce(v_item.unit_cost_snap, 0), 'order_item', v_item.id,
        'Reversed: ' || v_reason, p_actor
      );
    end if;
    update public.order_items set item_status = 'pending' where id = v_item.id;
  end loop;
end;
$$;

create or replace function public.set_order_status(
  p_order_id uuid,
  p_to text,
  p_actor uuid,
  p_owner boolean,
  p_cashier boolean,
  p_florist boolean,
  p_reason text default null,
  p_override boolean default false
) returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_from text;
  v_gate text;
  v_gate_msg text;
  v_delivery public.deliveries%rowtype;
  v_has_delivery boolean := false;
  v_verified numeric(12,2);
  v_has_paid boolean;
  v_can boolean := false;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_note text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  v_from := v_order.status;

  if v_from = p_to then
    return v_order;
  end if;

  if p_to = 'in_production' or p_to = 'ready' then
    v_can := p_owner or p_cashier or p_florist;
  elsif p_to in ('confirmed', 'out_for_delivery', 'completed') then
    v_can := p_owner or p_cashier;
  elsif p_to = 'cancelled' then
    v_can := p_owner or p_cashier;
  else
    v_can := false;
  end if;
  if not v_can then
    raise exception 'You do not have permission to set this order status';
  end if;

  if not (
    (v_from = 'quote_pending' and p_to in ('quoted', 'cancelled')) or
    (v_from = 'quoted' and p_to in ('quote_pending', 'awaiting_payment', 'cancelled')) or
    (v_from = 'awaiting_payment' and p_to in ('confirmed', 'expired', 'cancelled')) or
    (v_from = 'confirmed' and p_to in ('in_production', 'ready', 'completed', 'cancelled')) or
    (v_from = 'in_production' and p_to in ('ready', 'cancelled')) or
    (v_from = 'ready' and p_to in ('in_production', 'out_for_delivery', 'completed', 'cancelled')) or
    (v_from = 'out_for_delivery' and p_to in ('completed', 'ready')) or
    (v_from = 'expired' and p_to in ('awaiting_payment', 'cancelled'))
  ) then
    raise exception 'Invalid status transition: % → %', v_from, p_to;
  end if;

  v_gate := null;
  v_gate_msg := null;

  if p_to = 'confirmed' then
    select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
      into v_verified
      from public.payments where order_id = p_order_id and status = 'verified';
    if v_verified < v_order.min_payment_required and v_order.source = 'website' then
      v_gate := 'payment_minimum';
      v_gate_msg := 'Minimum payment has not been verified yet';
    end if;
  elsif p_to = 'out_for_delivery' then
    select * into v_delivery from public.deliveries where order_id = p_order_id;
    v_has_delivery := found;
    if v_order.delivery_fee_status <> 'set' then
      v_gate := 'delivery_fee';
      v_gate_msg := 'Delivery fee must be set before dispatch';
    elsif not v_has_delivery or (
      v_delivery.carrier_type is null and coalesce(v_delivery.courier_name, '') = ''
    ) then
      v_gate := 'carrier';
      v_gate_msg := 'Assign a rider or courier before dispatch';
    end if;
  elsif p_to = 'completed' and v_from = 'ready' then
    if v_order.balance <> 0 then
      raise exception 'Balance must be zero before completing a pickup';
    end if;
  elsif p_to = 'cancelled' then
    if v_reason is null then
      raise exception 'Cancellation reason is required';
    end if;
    select exists (
      select 1 from public.payments where order_id = p_order_id and status = 'verified'
    ) into v_has_paid;
    if v_has_paid and not p_owner then
      raise exception 'Only an owner can cancel an order with verified payments';
    end if;
  end if;

  if v_gate is not null then
    if not (p_override and (p_owner or p_cashier) and v_reason is not null) then
      raise exception '%', v_gate_msg;
    end if;
    insert into public.gate_overrides (order_id, gate, reason, user_id)
    values (p_order_id, v_gate, v_reason, p_actor);
  end if;

  if p_to = 'in_production' and v_from = 'ready' then
    perform public.reverse_order_consumption(p_order_id, p_actor, v_reason);
  end if;

  update public.orders set
    status = p_to,
    confirmed_at = case when p_to = 'confirmed' then coalesce(confirmed_at, now()) else confirmed_at end,
    ready_at = case
      when p_to = 'ready' then coalesce(ready_at, now())
      when p_to = 'in_production' and v_from = 'ready' then null
      else ready_at
    end,
    completed_at = case when p_to = 'completed' then coalesce(completed_at, now()) else completed_at end,
    cancelled_at = case when p_to = 'cancelled' then now() else cancelled_at end,
    cancel_reason = case when p_to = 'cancelled' then v_reason else cancel_reason end,
    refund_due = case when p_to = 'cancelled' then v_order.amount_paid > 0 else refund_due end
  where id = p_order_id
  returning * into v_order;

  if p_to = 'ready' then
    perform public.consume_order_materials(p_order_id, p_actor);
  end if;
  if p_to = 'completed' then
    perform public.consume_order_materials(p_order_id, p_actor);
    update public.deliveries set
      status = 'delivered', delivered_at = coalesce(delivered_at, now())
    where order_id = p_order_id;
  end if;
  if p_to = 'out_for_delivery' then
    update public.deliveries set
      status = 'out_for_delivery',
      dispatched_at = coalesce(dispatched_at, now()),
      cod_amount = greatest(v_order.balance, 0)
    where order_id = p_order_id;
  end if;
  if p_to = 'ready' and v_from = 'out_for_delivery' then
    update public.deliveries set status = 'failed' where order_id = p_order_id;
  end if;

  v_note := case when v_gate is not null then 'Override: ' || v_reason else v_reason end;
  if p_to = 'out_for_delivery' and v_order.balance > 0 then
    v_note := coalesce(v_note || '; ', '') || 'COD ₱' || to_char(v_order.balance, 'FM999999990.00');
  end if;

  insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind, actor_user_id)
  values (p_order_id, 'status_changed', v_from, p_to, v_note, 'staff', p_actor);

  return v_order;
end;
$$;

create or replace function public.remove_order_item(
  p_order_id uuid,
  p_item_id uuid,
  p_reason text,
  p_actor uuid
) returns public.order_items
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
  v_unit public.product_units%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.staff_has_branch_role(p_actor, v_order.branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier can edit order items';
  end if;
  if v_order.status not in ('confirmed', 'in_production') then
    raise exception 'Items can only be removed while the order is confirmed or in production';
  end if;

  select * into v_item
    from public.order_items
   where id = p_item_id and order_id = p_order_id and voided_at is null
   for update;
  if not found then raise exception 'Order item not found'; end if;
  if v_item.item_status = 'ready' and v_item.fulfillment_mode <> 'from_unit' then
    raise exception 'Undo Ready before removing this item';
  end if;

  if v_item.fulfillment_mode = 'from_unit' and v_item.product_unit_id is not null then
    select * into v_unit from public.product_units where id = v_item.product_unit_id for update;
    if found and v_unit.sold_order_item_id = v_item.id then
      update public.product_units
         set status = 'in_stock', sold_order_item_id = null
       where id = v_unit.id;
      insert into public.finished_movements (
        branch_id, variant_id, product_unit_id, type, qty, unit_cost,
        ref_type, ref_id, reason, created_by
      ) values (
        v_order.branch_id, v_unit.variant_id, v_unit.id, 'returned', 1, v_unit.unit_cost,
        'order_item', v_item.id, 'Unit fulfillment removed with order item', p_actor
      );
    end if;
  end if;

  update public.order_items set
    voided_at = now(),
    voided_by = p_actor,
    void_reason = v_reason
  where id = v_item.id
  returning * into v_item;

  insert into public.order_events (order_id, type, note, actor_kind, actor_user_id)
  values (
    p_order_id, 'item_removed',
    v_item.product_name_snap || ' — ' || v_item.variant_name_snap || ' × ' ||
      to_char(v_item.qty, 'FM999999990.###') || coalesce(' · ' || v_reason, ''),
    'staff', p_actor
  );

  perform public.recalc_order_totals(p_order_id);
  update public.orders set refund_due = amount_paid > total where id = p_order_id;
  return v_item;
end;
$$;

create or replace function public.undo_order_item_unit(
  p_order_id uuid,
  p_item_id uuid,
  p_actor uuid
) returns public.order_items
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
  v_unit public.product_units%rowtype;
  v_variant record;
  v_unit_cost numeric(12,2);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.staff_has_branch_role(p_actor, v_order.branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier can edit order items';
  end if;
  if v_order.status not in ('confirmed', 'in_production') then
    raise exception 'Undo Ready before changing a stocked item';
  end if;

  select * into v_item
    from public.order_items
   where id = p_item_id and order_id = p_order_id and voided_at is null
   for update;
  if not found then raise exception 'Order item not found'; end if;
  if v_item.fulfillment_mode <> 'from_unit' or v_item.product_unit_id is null then
    raise exception 'This item is not fulfilled from a display unit';
  end if;

  select * into v_unit from public.product_units where id = v_item.product_unit_id for update;
  if not found then raise exception 'Display unit not found'; end if;

  if v_unit.sold_order_item_id = v_item.id then
    update public.product_units
       set status = 'in_stock', sold_order_item_id = null
     where id = v_unit.id;
    insert into public.finished_movements (
      branch_id, variant_id, product_unit_id, type, qty, unit_cost,
      ref_type, ref_id, reason, created_by
    ) values (
      v_order.branch_id, v_unit.variant_id, v_unit.id, 'returned', 1, v_unit.unit_cost,
      'order_item', v_item.id, 'Unit fulfillment undone', p_actor
    );
  end if;

  select v.id, v.name, v.misc_cost, v.manual_unit_cost, p.name as product_name, p.is_addon
    into v_variant
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.id = v_unit.variant_id;

  if v_variant.is_addon then
    v_unit_cost := round(
      coalesce(v_variant.manual_unit_cost, 0) + coalesce(v_variant.misc_cost, 0), 2
    );
  else
    select round(
             coalesce(sum(ri.quantity * m.unit_cost), 0) + coalesce(v_variant.misc_cost, 0),
             2
           )
      into v_unit_cost
      from public.recipe_items ri
      join public.materials m on m.id = ri.material_id
     where ri.variant_id = v_unit.variant_id;
  end if;

  delete from public.order_item_materials where order_item_id = v_item.id;
  if not v_variant.is_addon then
    insert into public.order_item_materials (order_item_id, material_id, qty, created_by)
    select v_item.id, ri.material_id, ri.quantity * v_item.qty, p_actor
      from public.recipe_items ri
     where ri.variant_id = v_unit.variant_id
    on conflict (order_item_id, material_id) do nothing;
  end if;

  update public.order_items set
    fulfillment_mode = case when v_variant.is_addon then 'counted' else 'made_to_order' end,
    product_unit_id = null,
    unit_cost_snap = v_unit_cost,
    item_status = 'pending'
  where id = v_item.id
  returning * into v_item;

  insert into public.order_events (order_id, type, note, actor_kind, actor_user_id)
  values (
    p_order_id, 'unit_fulfillment_undone',
    'Unit ' || v_unit.unit_code || ' returned to stock; line back to ' ||
      case when v_variant.is_addon then 'counted' else 'made-to-order' end,
    'staff', p_actor
  );

  perform public.recalc_order_totals(p_order_id);
  return v_item;
end;
$$;
