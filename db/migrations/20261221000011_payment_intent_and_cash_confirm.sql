-- D-53: customer payment preference (Cash on Delivery / Cash on Pickup), staff
-- cash confirmation from QR scanning, and centralized staff payment recording
-- with cash-movement hooks.

alter table public.orders
  add column if not exists payment_intent text not null default 'unspecified'
    check (payment_intent in ('unspecified','online','cash_on_delivery','cash_on_pickup')),
  add column if not exists payment_intent_at timestamptz;

-- Central staff payment entry: creates an auto-verified payment, links an open
-- cash session for Cash payments, writes the cash-movement hook, recalculates
-- order totals and logs the order event.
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

-- One-tap cash confirmation for counter/pickup scanning (or full-balance cash
-- recording from the order view). Blocks when a rider is already holding
-- unremitted COD cash for that delivery, to avoid double collection.
create or replace function public.confirm_cash_payment(
  p_order_id uuid,
  p_actor uuid
) returns public.payments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_cash_method_id uuid;
  v_payment public.payments%rowtype;
  v_amount numeric(12,2);
  v_unremitted numeric(12,2) := 0;
  v_intent text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.status in ('cancelled', 'expired') then
    raise exception 'This order is closed';
  end if;
  v_amount := round(v_order.balance, 2);
  if v_amount <= 0 then
    raise exception 'There is no balance due on this order';
  end if;

  if v_order.fulfillment_type = 'delivery' then
    select coalesce(sum(d.collected_amount), 0) into v_unremitted
      from public.deliveries d
     where d.order_id = p_order_id
       and d.collected_amount > 0
       and not exists (
         select 1
           from public.rider_remittance_items ri
           join public.rider_remittances r on r.id = ri.remittance_id
          where ri.delivery_id = d.id and r.status = 'verified'
       );
    if v_unremitted > 0 then
      raise exception 'Rider has unremitted COD of ₱% — verify the rider remittance instead',
        to_char(v_unremitted, 'FM999999990.00');
    end if;
  end if;

  select id into v_cash_method_id
    from public.payment_methods
   where code = 'cash' and is_active;
  if v_cash_method_id is null then
    raise exception 'Cash payment method is inactive';
  end if;

  v_payment := public.record_staff_payment(
    p_order_id, v_cash_method_id, 'payment', v_amount, null, p_actor
  );

  v_intent := case when v_order.fulfillment_type = 'delivery'
    then 'cash_on_delivery' else 'cash_on_pickup' end;
  update public.orders set
    payment_intent = v_intent,
    payment_intent_at = coalesce(payment_intent_at, now())
  where id = p_order_id;

  return v_payment;
end;
$$;
