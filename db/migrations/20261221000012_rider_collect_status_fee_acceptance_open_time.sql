-- D-54: rider-collected COD status, delivery rider-fee agreement workflow,
-- and default Open time slot.

-- ---------------------------------------------------------------------------
-- Open time slot (default / first option)
-- ---------------------------------------------------------------------------

insert into public.time_slots (
  letter, label, start_time, end_time, color_hex, color_name, sort_order, is_active
) values (
  'O', 'Open time', '00:00', '23:59', '#6B5B63', 'Neutral', 0, true
)
on conflict (letter) do nothing;

-- ---------------------------------------------------------------------------
-- Orders: rider-collected COD status (customer settled, shop to collect)
-- ---------------------------------------------------------------------------

alter table public.orders
  add column if not exists rider_collect_due numeric(12,2) not null default 0
    check (rider_collect_due >= 0);

alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders
  add constraint orders_payment_status_check
  check (payment_status in (
    'unpaid','partially_paid','paid','overpaid','refunded','to_collect_from_rider'
  ));

-- ---------------------------------------------------------------------------
-- Deliveries: rider fee acceptance workflow
-- ---------------------------------------------------------------------------

alter table public.deliveries
  add column if not exists rider_fee_status text not null default 'pending'
    check (rider_fee_status in ('pending','accepted','change_requested')),
  add column if not exists rider_fee_proposed numeric(12,2)
    check (rider_fee_proposed is null or rider_fee_proposed >= 0),
  add column if not exists rider_fee_note text,
  add column if not exists rider_fee_accepted_at timestamptz;

-- Existing deliveries predate the workflow; keep them accepted.
update public.deliveries set
  rider_fee_status = 'accepted',
  rider_fee_accepted_at = coalesce(dispatched_at, delivered_at, created_at, now())
where rider_fee_status = 'pending' and created_at < now();

-- Backfill rider_collect_due from delivered cash not yet verified.
update public.orders o set rider_collect_due = coalesce((
  select sum(d.collected_amount)
    from public.deliveries d
   where d.order_id = o.id
     and d.status = 'delivered'
     and d.collected_amount > 0
     and not exists (
       select 1
         from public.rider_remittance_items ri
         join public.rider_remittances r on r.id = ri.remittance_id
        where ri.delivery_id = d.id and r.status = 'verified'
     )
), 0);

-- ---------------------------------------------------------------------------
-- recalc_order_totals: customer balance excludes cash already collected by rider;
-- payment_status becomes to_collect_from_rider when customer is settled but the
-- shop has not yet received/verified the rider remittance.
-- ---------------------------------------------------------------------------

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

  -- Keep COD amount in sync with the customer balance for active deliveries.
  update public.deliveries
     set cod_amount = greatest(v_order.balance, 0)
   where order_id = p_order_id
     and status in ('pending', 'assigned', 'out_for_delivery');

  return v_order;
end;
$$;

-- Backfill totals/statuses using the new status logic.
do $$
declare
  v_order record;
begin
  for v_order in select id from public.orders loop
    perform public.recalc_order_totals(v_order.id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- assign_delivery_carrier: fee agreement state when assigning/changing carrier
-- ---------------------------------------------------------------------------

create or replace function public.assign_delivery_carrier(
  p_order_id uuid,
  p_carrier_type text,
  p_rider_id uuid,
  p_courier_name text,
  p_courier_ref text,
  p_rider_fee numeric,
  p_actor uuid
) returns public.deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
  v_rider public.riders%rowtype;
  v_control text;
  v_fee numeric(12,2);
  v_old_fee numeric(12,2);
  v_old_rider uuid;
  v_fee_status text;
  v_fee_accepted_at timestamptz;
  v_fee_proposed numeric(12,2);
  v_fee_note text;
  v_courier_name text := nullif(btrim(coalesce(p_courier_name, '')), '');
  v_courier_ref text := nullif(btrim(coalesce(p_courier_ref, '')), '');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.fulfillment_type <> 'delivery' then
    raise exception 'Only delivery orders can be assigned a courier';
  end if;
  if v_order.status in ('completed', 'cancelled', 'expired') then
    raise exception 'Courier cannot be changed on a completed or cancelled order';
  end if;
  if p_carrier_type not in ('rider', 'courier') then
    raise exception 'Choose rider or courier';
  end if;

  if p_carrier_type = 'rider' then
    if p_rider_id is null then
      raise exception 'Choose a rider';
    end if;
    select * into v_rider from public.riders where id = p_rider_id and is_active;
    if not found then
      raise exception 'Rider not found or inactive';
    end if;
  else
    if v_courier_name is null then
      raise exception 'Enter the courier name';
    end if;
  end if;

  if p_rider_fee is not null then
    if p_rider_fee < 0 then
      raise exception 'Rider fee cannot be negative';
    end if;
    v_fee := round(p_rider_fee, 2);
  end if;

  insert into public.deliveries (order_id, status, created_by)
  values (p_order_id, 'pending', p_actor)
  on conflict (order_id) do nothing;

  select * into v_delivery from public.deliveries where order_id = p_order_id for update;
  if v_delivery.rider_pay_status = 'paid' then
    raise exception 'This delivery has already been paid; courier cannot be changed';
  end if;

  v_control := v_delivery.control_no;
  if v_control is null then
    select public.next_code('DL', null, 'DL', 3) into v_control;
  end if;
  v_old_fee := coalesce(v_delivery.rider_fee, 0);
  v_old_rider := v_delivery.rider_id;
  v_fee := coalesce(v_fee, v_old_fee);
  v_fee_status := v_delivery.rider_fee_status;
  v_fee_accepted_at := v_delivery.rider_fee_accepted_at;
  v_fee_proposed := v_delivery.rider_fee_proposed;
  v_fee_note := v_delivery.rider_fee_note;

  if p_carrier_type = 'courier' then
    v_fee_status := 'accepted';
    v_fee_accepted_at := coalesce(v_fee_accepted_at, now());
    v_fee_proposed := null;
    v_fee_note := null;
  elsif p_rider_id is distinct from v_old_rider
     or (p_rider_fee is not null and round(p_rider_fee, 2) <> v_old_fee) then
    v_fee_status := 'pending';
    v_fee_accepted_at := null;
    v_fee_proposed := null;
    v_fee_note := null;
  end if;

  update public.deliveries set
    carrier_type = p_carrier_type,
    rider_id = case when p_carrier_type = 'rider' then p_rider_id else null end,
    courier_name = case when p_carrier_type = 'courier' then v_courier_name else null end,
    courier_ref = case when p_carrier_type = 'courier' then v_courier_ref else null end,
    control_no = v_control,
    rider_fee = v_fee,
    rider_fee_status = v_fee_status,
    rider_fee_accepted_at = v_fee_accepted_at,
    rider_fee_proposed = v_fee_proposed,
    rider_fee_note = v_fee_note,
    status = case when status = 'pending' then 'assigned' else status end
  where id = v_delivery.id
  returning * into v_delivery;

  insert into public.order_events (order_id, type, to_value, note, actor_kind, actor_user_id)
  values (
    p_order_id,
    'courier_assigned',
    p_carrier_type,
    case when p_carrier_type = 'rider'
      then v_rider.full_name || ' · ' || v_control
      else v_courier_name || coalesce(' (' || v_courier_ref || ')', '') || ' · ' || v_control
    end,
    'staff',
    p_actor
  );

  return v_delivery;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rider fee agreement functions
-- ---------------------------------------------------------------------------

create or replace function public.rider_accept_rider_fee(
  p_order_id uuid,
  p_rider_id uuid
) returns public.deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rider public.riders%rowtype;
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
begin
  select * into v_rider from public.riders where id = p_rider_id and is_active;
  if not found then
    raise exception 'Rider not found or inactive';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  select * into v_delivery from public.deliveries where order_id = p_order_id for update;
  if not found then
    raise exception 'No delivery record yet — ask staff';
  end if;
  if v_delivery.carrier_type <> 'rider' or v_delivery.rider_id <> p_rider_id then
    raise exception 'This delivery is assigned to another rider';
  end if;
  if v_order.status in ('completed', 'cancelled', 'expired')
     or v_delivery.status in ('out_for_delivery', 'delivered') then
    raise exception 'Rider fee can only be changed before pickup';
  end if;
  if v_delivery.rider_fee_status = 'accepted' then
    return v_delivery;
  end if;
  if v_delivery.rider_fee_status = 'change_requested' then
    raise exception 'Waiting for staff to approve your requested rider fee';
  end if;
  if coalesce(v_delivery.rider_fee, 0) <= 0 then
    raise exception 'No rider fee has been set — enter your fee to request approval';
  end if;

  update public.deliveries set
    rider_fee_status = 'accepted',
    rider_fee_accepted_at = now(),
    rider_fee_proposed = null,
    rider_fee_note = null
  where id = v_delivery.id
  returning * into v_delivery;

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id, actor_rider_id
  ) values (
    p_order_id,
    'rider_fee_accepted',
    to_char(v_delivery.rider_fee, 'FM999999990.00'),
    'Rider accepted fee ₱' || to_char(v_delivery.rider_fee, 'FM999999990.00'),
    'rider',
    null::uuid,
    p_rider_id
  );

  return v_delivery;
end;
$$;

create or replace function public.rider_request_rider_fee(
  p_order_id uuid,
  p_rider_id uuid,
  p_proposed_fee numeric,
  p_note text default null
) returns public.deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rider public.riders%rowtype;
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
  v_proposed numeric(12,2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_rider from public.riders where id = p_rider_id and is_active;
  if not found then
    raise exception 'Rider not found or inactive';
  end if;
  if p_proposed_fee is null or p_proposed_fee <= 0 then
    raise exception 'Enter a rider fee greater than 0';
  end if;
  v_proposed := round(p_proposed_fee, 2);

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  select * into v_delivery from public.deliveries where order_id = p_order_id for update;
  if not found then
    raise exception 'No delivery record yet — ask staff';
  end if;
  if v_delivery.carrier_type <> 'rider' or v_delivery.rider_id <> p_rider_id then
    raise exception 'This delivery is assigned to another rider';
  end if;
  if v_order.status in ('completed', 'cancelled', 'expired')
     or v_delivery.status in ('out_for_delivery', 'delivered') then
    raise exception 'Rider fee can only be changed before pickup';
  end if;

  update public.deliveries set
    rider_fee_status = 'change_requested',
    rider_fee_proposed = v_proposed,
    rider_fee_note = v_note,
    rider_fee_accepted_at = null
  where id = v_delivery.id
  returning * into v_delivery;

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id, actor_rider_id
  ) values (
    p_order_id,
    'rider_fee_change_requested',
    to_char(v_proposed, 'FM999999990.00'),
    'Rider requested fee ₱' || to_char(v_proposed, 'FM999999990.00') ||
      ' (current ₱' || to_char(coalesce(v_delivery.rider_fee, 0), 'FM999999990.00') || ')' ||
      coalesce(' · ' || v_note, ''),
    'rider',
    null::uuid,
    p_rider_id
  );

  return v_delivery;
end;
$$;

create or replace function public.staff_approve_rider_fee(
  p_order_id uuid,
  p_actor uuid
) returns public.deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
  v_amount numeric(12,2);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  select * into v_delivery from public.deliveries where order_id = p_order_id for update;
  if not found then
    raise exception 'No delivery record yet';
  end if;
  if v_delivery.carrier_type <> 'rider' then
    raise exception 'Only in-house rider fees need approval';
  end if;
  if v_order.status in ('completed', 'cancelled', 'expired')
     or v_delivery.status in ('out_for_delivery', 'delivered') then
    raise exception 'Rider fee can only be changed before pickup';
  end if;
  if v_delivery.rider_fee_status = 'accepted' then
    return v_delivery;
  end if;
  if v_delivery.rider_fee_status <> 'change_requested'
     or coalesce(v_delivery.rider_fee_proposed, 0) <= 0 then
    raise exception 'No rider fee request to approve';
  end if;
  v_amount := round(v_delivery.rider_fee_proposed, 2);

  update public.deliveries set
    rider_fee = v_amount,
    rider_fee_status = 'accepted',
    rider_fee_proposed = null,
    rider_fee_note = null,
    rider_fee_accepted_at = now()
  where id = v_delivery.id
  returning * into v_delivery;

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id
  ) values (
    p_order_id,
    'rider_fee_approved',
    to_char(v_amount, 'FM999999990.00'),
    'Staff approved rider fee ₱' || to_char(v_amount, 'FM999999990.00'),
    'staff',
    p_actor
  );

  return v_delivery;
end;
$$;

-- ---------------------------------------------------------------------------
-- rider_start_delivery: require accepted rider fee before pickup
-- ---------------------------------------------------------------------------

create or replace function public.rider_start_delivery(
  p_order_id uuid,
  p_rider_id uuid
) returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rider public.riders%rowtype;
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
begin
  select * into v_rider from public.riders where id = p_rider_id and is_active;
  if not found then
    raise exception 'Rider not found or inactive';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.fulfillment_type <> 'delivery' then
    raise exception 'This is a pickup order — it is not a rider delivery';
  end if;

  select * into v_delivery from public.deliveries where order_id = p_order_id for update;
  if not found then
    raise exception 'No delivery record yet — ask staff';
  end if;
  if v_delivery.carrier_type <> 'rider' or v_delivery.rider_id <> p_rider_id then
    raise exception 'This delivery is assigned to another rider';
  end if;
  if v_delivery.rider_fee_status <> 'accepted' then
    raise exception 'Accept your rider fee before picking up this delivery';
  end if;

  if v_order.status = 'out_for_delivery' then
    return v_order;
  end if;
  if v_order.status = 'completed' then
    raise exception 'This order has already been delivered';
  end if;
  if v_order.status in ('cancelled', 'expired') then
    raise exception 'This order is closed';
  end if;
  if v_order.status <> 'ready' then
    raise exception 'Order is not ready yet — ask staff';
  end if;
  if v_order.delivery_fee_status <> 'set' then
    raise exception 'Delivery fee is not set yet — ask staff';
  end if;

  update public.orders set status = 'out_for_delivery'
  where id = p_order_id
  returning * into v_order;

  update public.deliveries set
    status = 'out_for_delivery',
    dispatched_at = coalesce(dispatched_at, now()),
    cod_amount = greatest(v_order.balance, 0)
  where id = v_delivery.id;

  insert into public.order_events (
    order_id, type, from_value, to_value, note, actor_kind, actor_user_id, actor_rider_id
  ) values (
    p_order_id,
    'status_changed',
    'ready',
    'out_for_delivery',
    'Picked up by rider ' || v_rider.full_name,
    'rider',
    null::uuid,
    p_rider_id
  );

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- rider_mark_delivered: customer paid cash to rider -> customer settled, shop
-- to collect from rider until remittance verified.
-- ---------------------------------------------------------------------------

create or replace function public.rider_mark_delivered(
  p_order_id uuid,
  p_rider_id uuid,
  p_collected_amount numeric,
  p_received_by text default null
) returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rider public.riders%rowtype;
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
  v_collected numeric(12,2);
  v_received_by text := nullif(btrim(coalesce(p_received_by, '')), '');
begin
  select * into v_rider from public.riders where id = p_rider_id and is_active;
  if not found then
    raise exception 'Rider not found or inactive';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.fulfillment_type <> 'delivery' then
    raise exception 'This is a pickup order — it is not a rider delivery';
  end if;

  select * into v_delivery from public.deliveries where order_id = p_order_id for update;
  if not found then
    raise exception 'No delivery record yet — ask staff';
  end if;
  if v_delivery.carrier_type <> 'rider' or v_delivery.rider_id <> p_rider_id then
    raise exception 'This delivery is assigned to another rider';
  end if;

  if v_order.status = 'completed' then
    raise exception 'This order has already been delivered';
  end if;
  if v_order.status in ('cancelled', 'expired') then
    raise exception 'This order is closed';
  end if;
  if v_order.status <> 'out_for_delivery' then
    raise exception 'Start the delivery (pick up) before marking it delivered';
  end if;

  if not exists (
    select 1 from public.attachments
     where owner_type = 'delivery'
       and owner_id = v_delivery.id
       and kind = 'delivery_proof'
  ) then
    raise exception 'Attach at least one delivery photo before marking delivered';
  end if;

  if p_collected_amount is null or p_collected_amount < 0 then
    raise exception 'Enter a valid amount collected from the recipient';
  end if;
  v_collected := round(p_collected_amount, 2);
  if v_collected > greatest(v_order.balance, 0) then
    raise exception 'Collected amount cannot be more than the remaining balance (₱%)',
      to_char(greatest(v_order.balance, 0), 'FM999999990.00');
  end if;

  update public.orders set
    status = 'completed',
    completed_at = coalesce(completed_at, now()),
    rider_collect_due = v_collected
  where id = p_order_id
  returning * into v_order;

  perform public.consume_order_materials(p_order_id, null);

  update public.deliveries set
    status = 'delivered',
    delivered_at = coalesce(delivered_at, now()),
    collected_amount = v_collected,
    received_by = v_received_by
  where id = v_delivery.id;

  insert into public.order_events (
    order_id, type, from_value, to_value, note, actor_kind, actor_user_id, actor_rider_id
  ) values (
    p_order_id,
    'status_changed',
    'out_for_delivery',
    'completed',
    'Delivered by rider ' || v_rider.full_name ||
      ' · collected ₱' || to_char(v_collected, 'FM999999990.00') ||
      coalesce(' · received by ' || v_received_by, '') ||
      case when v_collected > 0 then ' · collect from rider' else '' end,
    'rider',
    null::uuid,
    p_rider_id
  );

  return public.recalc_order_totals(p_order_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- verify_rider_remittance: clear rider_collect_due as payments are verified
-- ---------------------------------------------------------------------------

create or replace function public.verify_rider_remittance(
  p_remittance_id uuid,
  p_verifier uuid,
  p_is_owner boolean
) returns public.rider_remittances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rem public.rider_remittances%rowtype;
  v_method public.payment_methods%rowtype;
  v_item record;
  v_delivery public.deliveries%rowtype;
  v_order public.orders%rowtype;
  v_payment_no text;
  v_payment_id uuid;
  v_session_id uuid;
  v_recipient_name text;
  v_count integer := 0;
begin
  select * into v_rem from public.rider_remittances where id = p_remittance_id for update;
  if not found then
    raise exception 'Remittance not found';
  end if;
  if v_rem.status = 'verified' then
    return v_rem;
  end if;
  if v_rem.status = 'rejected' then
    raise exception 'This remittance was rejected; the rider must resubmit';
  end if;

  select * into v_method from public.payment_methods where id = v_rem.method_id;
  if not found then
    raise exception 'Payment method not found';
  end if;

  if v_method.code = 'cash' then
    if v_rem.recipient_staff_id is null then
      raise exception 'Cash remittance has no recipient staff';
    end if;
    if p_verifier <> v_rem.recipient_staff_id and not coalesce(p_is_owner, false) then
      select full_name into v_recipient_name from public.staff_profiles where user_id = v_rem.recipient_staff_id;
      raise exception 'This cash remittance was declared to % — only that staff member or an owner can verify',
        coalesce(v_recipient_name, 'the selected staff member');
    end if;
    select cs.id into v_session_id
      from public.cash_sessions cs
     where cs.branch_id = v_rem.branch_id and cs.status = 'open'
     order by cs.opened_at desc
     limit 1;
  end if;

  perform 1
     from public.deliveries d
    where d.id in (
      select ri.delivery_id from public.rider_remittance_items ri
       where ri.remittance_id = p_remittance_id
    )
    order by d.id
      for update;

  for v_item in
    select ri.id, ri.delivery_id, ri.amount
      from public.rider_remittance_items ri
     where ri.remittance_id = p_remittance_id
     order by ri.delivery_id
  loop
    select * into v_delivery from public.deliveries where id = v_item.delivery_id;
    select * into v_order from public.orders where id = v_delivery.order_id for update;

    if v_delivery.status <> 'delivered' then
      raise exception 'Delivery % is not delivered',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;
    if v_delivery.collected_amount < v_item.amount then
      raise exception 'Delivery % collected amount changed; ask the rider to resubmit',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;
    if exists (
      select 1
        from public.rider_remittance_items ri2
        join public.rider_remittances r2 on r2.id = ri2.remittance_id
       where ri2.delivery_id = v_item.delivery_id
         and r2.status = 'verified'
         and r2.id <> p_remittance_id
    ) then
      raise exception 'Delivery % was already remitted in another remittance',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;

    select public.next_code('PY', null, 'PY', 4) into v_payment_no;

    insert into public.payments (
      payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
      paid_at, status, submitted_by_kind, submitted_by_rider_id, verified_by,
      verified_at, cash_session_id, rider_remittance_id
    ) values (
      v_payment_no, v_order.id, v_order.branch_id, v_rem.method_id, 'payment',
      v_item.amount, v_rem.reference_no, now(), 'verified', 'rider',
      v_rem.rider_id, p_verifier, now(), v_session_id, v_rem.id
    )
    returning id into v_payment_id;

    if v_method.code = 'cash' and v_session_id is not null then
      insert into public.cash_movements (
        session_id, type, amount, ref_type, ref_id, created_by
      ) values (
        v_session_id, 'sale', v_item.amount, 'payment', v_payment_id, p_verifier
      );
    end if;

    update public.orders set
      rider_collect_due = greatest(rider_collect_due - v_item.amount, 0)
    where id = v_order.id;

    perform public.recalc_order_totals(v_order.id);

    insert into public.order_events (
      order_id, type, to_value, note, actor_kind, actor_user_id
    ) values (
      v_order.id,
      'payment_verified',
      v_payment_no,
      v_rem.remittance_no || ' · ' || v_method.name || ' · ₱' ||
        to_char(v_item.amount, 'FM999999990.00') || ' · rider remittance verified',
      'staff',
      p_verifier
    );

    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'Remittance has no deliveries';
  end if;

  perform set_config('app.allow_remittance_status_update', 'on', true);
  update public.rider_remittances set
    status = 'verified',
    verified_by = p_verifier,
    verified_at = now(),
    rejection_reason = null,
    cash_session_id = v_session_id
  where id = p_remittance_id
  returning * into v_rem;
  perform set_config('app.allow_remittance_status_update', 'off', true);

  return v_rem;
end;
$$;

-- ---------------------------------------------------------------------------
-- record_staff_payment: do not let staff double-collect cash already collected
-- by a rider; only the customer's remaining balance may be recorded.
-- ---------------------------------------------------------------------------

create or replace function public.record_staff_payment(
  p_order_id uuid,
  p_method_id uuid,
  p_kind text,
  p_amount numeric,
  p_reference_no text,
  p_actor uuid
) returns public.payments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_method public.payment_methods%rowtype;
  v_payment public.payments%rowtype;
  v_payment_no text;
  v_session_id uuid;
  v_net_paid numeric(12,2);
  v_amount numeric(12,2);
  v_reference_no text := nullif(btrim(coalesce(p_reference_no, '')), '');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if p_kind not in ('payment', 'refund') then
    raise exception 'Invalid payment kind';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount greater than 0';
  end if;
  if p_kind = 'payment' and v_order.status in ('cancelled', 'expired') then
    raise exception 'Closed orders cannot accept payments';
  end if;

  select * into v_method
    from public.payment_methods
   where id = p_method_id and is_active;
  if not found then
    raise exception 'Payment method is not available';
  end if;

  v_amount := round(p_amount, 2);
  if p_kind = 'payment'
     and coalesce(v_order.rider_collect_due, 0) > 0
     and v_amount > greatest(v_order.balance, 0) + 0.001 then
    raise exception 'This order has ₱% collected by a rider waiting for remittance — only the remaining customer balance (₱%) can be recorded here',
      to_char(v_order.rider_collect_due, 'FM999999990.00'),
      to_char(greatest(v_order.balance, 0), 'FM999999990.00');
  end if;

  if p_kind = 'refund' then
    select coalesce(sum(case when kind = 'payment' then amount when kind = 'refund' then -amount end), 0)
      into v_net_paid
      from public.payments
     where order_id = p_order_id and status = 'verified';
    if v_amount > v_net_paid then
      raise exception 'Refund cannot exceed net verified payments';
    end if;
  end if;

  if v_method.code = 'cash' then
    select cs.id into v_session_id
      from public.cash_sessions cs
     where cs.branch_id = v_order.branch_id and cs.status = 'open'
     order by cs.opened_at desc
     limit 1;
  end if;

  select public.next_code('PY', null, 'PY', 4) into v_payment_no;

  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
    paid_at, status, submitted_by_kind, submitted_by_user_id, verified_by,
    verified_at, cash_session_id, created_by
  ) values (
    v_payment_no, p_order_id, v_order.branch_id, p_method_id, p_kind, v_amount,
    v_reference_no, now(), 'verified', 'staff', p_actor, p_actor, now(),
    v_session_id, p_actor
  )
  returning * into v_payment;

  if v_method.code = 'cash' and v_session_id is not null then
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_session_id,
      case when p_kind = 'refund' then 'refund' else 'sale' end,
      case when p_kind = 'refund' then -v_amount else v_amount end,
      'payment',
      v_payment.id,
      p_actor
    );
  end if;

  perform public.recalc_order_totals(p_order_id);

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id
  ) values (
    p_order_id,
    'payment_recorded',
    p_kind,
    v_payment_no || ' · ' || p_kind || ' ₱' || to_char(v_amount, 'FM999999990.00') ||
      case when v_method.code = 'cash' then ' · cash' else ' · ' || v_method.name end,
    'staff',
    p_actor
  );

  return v_payment;
end;
$$;

-- ---------------------------------------------------------------------------
-- pay_riders: require accepted rider fee
-- ---------------------------------------------------------------------------

create or replace function public.pay_riders(
  p_delivery_ids uuid[],
  p_actor uuid,
  p_mode text default null
) returns public.rider_payouts
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_distinct_count integer;
  v_delivery public.deliveries%rowtype;
  v_order public.orders%rowtype;
  v_rider_id uuid;
  v_branch_id uuid;
  v_total numeric(12,2) := 0;
  v_unremitted numeric(12,2);
  v_mode text := nullif(btrim(coalesce(p_mode, '')), '');
  v_payout_no text;
  v_session_id uuid;
  v_payout public.rider_payouts%rowtype;
  v_first boolean := true;
  v_order_ids uuid[] := array[]::uuid[];
  v_paid_at timestamptz;
  v_paid_by text;
begin
  if p_delivery_ids is null or array_length(p_delivery_ids, 1) is null then
    raise exception 'Select at least one delivery to pay';
  end if;

  select count(*) into v_count
    from public.deliveries
   where id = any(p_delivery_ids);
  select count(distinct x.delivery_id) into v_distinct_count
    from unnest(p_delivery_ids) as x(delivery_id);
  if v_count <> array_length(p_delivery_ids, 1)
     or v_distinct_count <> v_count then
    raise exception 'One or more selected deliveries were not found';
  end if;

  if v_mode is not null and v_mode not in ('on_the_spot', 'end_of_day') then
    raise exception 'Invalid payout mode';
  end if;

  perform 1
     from public.deliveries
    where id = any(p_delivery_ids)
    order by id
      for update;

  for v_delivery in
    select * from public.deliveries
     where id = any(p_delivery_ids)
     order by id
  loop
    select * into v_order from public.orders where id = v_delivery.order_id;

    if v_delivery.carrier_type <> 'rider' or v_delivery.rider_id is null then
      raise exception 'Delivery % is not assigned to an in-house rider',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;

    if v_delivery.rider_pay_status = 'paid' then
      select rp.paid_at, coalesce(sp.full_name, sp.email, 'staff')
        into v_paid_at, v_paid_by
        from public.rider_payouts rp
        left join public.staff_profiles sp on sp.user_id = rp.paid_by
       where rp.id = v_delivery.rider_payout_id;
      raise exception 'Delivery % is already PAID on % by %',
        coalesce(v_delivery.control_no, v_delivery.id::text),
        coalesce(to_char(v_paid_at at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI'), 'unknown date'),
        coalesce(v_paid_by, 'staff');
    end if;
    if v_delivery.control_no is null then
      raise exception 'Assign a courier first so the delivery has a control number';
    end if;
    if v_delivery.status <> 'delivered' then
      raise exception 'Mark delivery % as delivered before paying the rider',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;
    if v_delivery.rider_fee_status <> 'accepted' then
      raise exception 'Rider fee for delivery % is not accepted yet',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;
    if v_delivery.rider_pay_status <> 'unpaid' then
      raise exception 'Delivery % cannot be paid',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;

    if v_first then
      v_rider_id := v_delivery.rider_id;
      v_branch_id := v_order.branch_id;
      v_first := false;
    elsif v_delivery.rider_id <> v_rider_id then
      raise exception 'All selected deliveries in one payout must belong to the same rider';
    elsif v_order.branch_id <> v_branch_id then
      raise exception 'All selected deliveries in one payout must belong to the same branch';
    end if;

    v_total := v_total + v_delivery.rider_fee;
    v_order_ids := array_append(v_order_ids, v_order.id);
  end loop;

  select coalesce(sum(d.collected_amount), 0) into v_unremitted
    from public.deliveries d
   where d.rider_id = v_rider_id
     and d.status = 'delivered'
     and d.collected_amount > 0
     and not exists (
       select 1
         from public.rider_remittance_items ri
         join public.rider_remittances r on r.id = ri.remittance_id
        where ri.delivery_id = d.id and r.status = 'verified'
     );
  if v_unremitted > 0 then
    raise exception 'Rider has unremitted COD of ₱% — verify the rider remittance before paying rider fees',
      to_char(v_unremitted, 'FM999999990.00');
  end if;

  if v_mode is null then
    v_mode := case when v_count = 1 then 'on_the_spot' else 'end_of_day' end;
  end if;
  if v_mode = 'on_the_spot' and v_count > 1 then
    raise exception 'On-the-spot payout covers one delivery only';
  end if;

  v_total := round(v_total, 2);
  select public.next_code('RP', null, 'RP', 3) into v_payout_no;

  select cs.id into v_session_id
    from public.cash_sessions cs
   where cs.branch_id = v_branch_id and cs.status = 'open'
   order by cs.opened_at desc
   limit 1;

  insert into public.rider_payouts (
    payout_no, rider_id, branch_id, mode, total, paid_at, paid_by,
    cash_session_id, created_by
  ) values (
    v_payout_no, v_rider_id, v_branch_id, v_mode, v_total, now(), p_actor,
    v_session_id, p_actor
  )
  returning * into v_payout;

  update public.deliveries set
    rider_pay_status = 'paid',
    rider_payout_id = v_payout.id
  where id = any(p_delivery_ids);

  if v_session_id is not null then
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_session_id, 'rider_payout', -v_total, 'rider_payout', v_payout.id, p_actor
    );
  end if;

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id
  )
  select distinct t.order_id, 'rider_paid', v_payout_no,
         'Rider payout ₱' || to_char(v_total, 'FM999999990.00'),
         'staff', p_actor
    from unnest(v_order_ids) as t(order_id);

  return v_payout;
end;
$$;
