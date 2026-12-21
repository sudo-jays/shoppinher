-- D-55: delivery fee creation guard and pending customer-fee promotion on
-- rider-fee approval (owner review 2026-12-21).
--
-- When a delivery order still has delivery_fee_status = 'pending' (legacy
-- orders, converted pickup->delivery orders, etc.) and staff approve a rider's
-- requested fee, the approved amount becomes the customer delivery fee,
-- totals are recalculated and refund_due is raised when the order was already
-- paid above the new total. When the customer fee is already 'set', approving
-- a rider fee changes only deliveries.rider_fee (the rider fee stays shop cost).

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

  if v_order.delivery_fee_status = 'pending' then
    update public.orders
       set delivery_fee = v_amount,
           delivery_fee_status = 'set'
     where id = p_order_id;

    v_order := public.recalc_order_totals(p_order_id);
    if v_order.amount_paid > v_order.total then
      update public.orders set refund_due = true where id = p_order_id;
    end if;

    insert into public.order_events (
      order_id, type, to_value, note, actor_kind, actor_user_id
    ) values (
      p_order_id,
      'delivery_fee_set',
      to_char(v_amount, 'FM999999990.00'),
      'Customer delivery fee set to ₱' || to_char(v_amount, 'FM999999990.00') ||
        ' from approved rider fee',
      'staff',
      p_actor
    );
  end if;

  return v_delivery;
end;
$$;
