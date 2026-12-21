-- D-49: pickup completion hard-guarded by balance; delivery balance becomes COD
-- (synced on totals recalculation and dispatch).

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
  v_status text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  select coalesce(sum(line_total), 0) into v_subtotal
    from public.order_items where order_id = p_order_id;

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

  if v_total > 0 and v_paid <= 0 then
    v_status := case when v_refunds > 0 then 'refunded' else 'unpaid' end;
  elsif v_paid < v_total then
    v_status := 'partially_paid';
  elsif v_paid = v_total then
    v_status := 'paid';
  else
    v_status := 'overpaid';
  end if;

  update public.orders set
    subtotal = v_subtotal,
    total = v_total,
    amount_paid = v_paid,
    balance = v_total - v_paid,
    payment_status = v_status
  where id = p_order_id
  returning * into v_order;

  -- Keep COD amount in sync with the outstanding balance for active deliveries.
  update public.deliveries
     set cod_amount = greatest(v_order.balance, 0)
   where order_id = p_order_id
     and status in ('pending', 'assigned', 'out_for_delivery');

  return v_order;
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

  -- Resolve role permission per DESIGN §10.2.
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

  -- Validate allowed transition edges (DESIGN §10.1).
  if not (
    (v_from = 'quote_pending' and p_to in ('quoted', 'cancelled')) or
    (v_from = 'quoted' and p_to in ('quote_pending', 'awaiting_payment', 'cancelled')) or
    (v_from = 'awaiting_payment' and p_to in ('confirmed', 'expired', 'cancelled')) or
    (v_from = 'confirmed' and p_to in ('in_production', 'ready', 'completed', 'cancelled')) or
    (v_from = 'in_production' and p_to in ('ready', 'cancelled')) or
    (v_from = 'ready' and p_to in ('out_for_delivery', 'completed', 'cancelled')) or
    (v_from = 'out_for_delivery' and p_to in ('completed', 'ready')) or
    (v_from = 'expired' and p_to in ('awaiting_payment', 'cancelled'))
  ) then
    raise exception 'Invalid status transition: % → %', v_from, p_to;
  end if;

  -- Gate checks.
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
    -- Hard guard (no override): pickup cannot complete with an unpaid balance.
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

  update public.orders set
    status = p_to,
    confirmed_at = case when p_to = 'confirmed' then coalesce(confirmed_at, now()) else confirmed_at end,
    ready_at = case when p_to = 'ready' then coalesce(ready_at, now()) else ready_at end,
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
