-- D-80: configurable custom-order feature + hard minimum-downpayment confirmation guard.
--
-- 1. settings.custom_orders_enabled (default true) controls new custom order
--    requests/quotes. Existing quote-stage orders can still be sent/answered so
--    disabling the feature never strands an in-flight quote. The trigger blocks
--    every new quote_pending order insert (public or staff New Order quote).
-- 2. Minimum downpayment is a hard confirmation gate: awaiting_payment website
--    / staff New Order orders cannot become confirmed until verified net
--    payments reach min_payment_required. The gate is enforced in both
--    set_order_status (no override) and an orders trigger so no future code
--    path or direct status update can bypass it.

insert into public.settings (key, value)
values ('custom_orders_enabled', 'true'::jsonb)
on conflict (key) do nothing;

create or replace function public.custom_orders_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select (value #>> '{}')::boolean
      from public.settings
     where key = 'custom_orders_enabled'
  ), true);
$$;

create or replace function public.orders_quote_creation_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.status = 'quote_pending' and not public.custom_orders_enabled() then
    raise exception 'Custom order requests are currently disabled in Storefront settings';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_orders_quote_creation_guard on public.orders;
create trigger trg_orders_quote_creation_guard
  before insert on public.orders
  for each row execute function public.orders_quote_creation_guard();

create or replace function public.orders_confirm_minimum_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_verified numeric(12,2);
begin
  if NEW.status = 'confirmed'
     and OLD.status is distinct from 'confirmed'
     and NEW.min_payment_required > 0 then
    select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
      into v_verified
      from public.payments
     where order_id = NEW.id and status = 'verified';
    if v_verified < NEW.min_payment_required then
      raise exception 'Minimum downpayment of ₱% must be verified before confirming this order',
        to_char(NEW.min_payment_required, 'FM999999990.00');
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_orders_confirm_minimum_guard on public.orders;
create trigger trg_orders_confirm_minimum_guard
  before update of status on public.orders
  for each row execute function public.orders_confirm_minimum_guard();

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
    (v_from = 'quote_pending' and p_to = 'cancelled') or
    (v_from = 'quoted' and p_to = 'cancelled') or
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
    -- Hard guard: minimum downpayment must be verified; no override path.
    select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
      into v_verified
      from public.payments where order_id = p_order_id and status = 'verified';
    if v_verified < v_order.min_payment_required then
      raise exception 'Minimum downpayment of ₱% must be verified before confirming this order',
        to_char(v_order.min_payment_required, 'FM999999990.00');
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
    expires_at = case when p_to = 'cancelled' then null else expires_at end,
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
