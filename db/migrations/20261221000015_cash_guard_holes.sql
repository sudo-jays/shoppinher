-- D-58: close cash-drawer guard loopholes (FR-FIN-01, FR-POS-06).
--
-- Every action that physically moves cash into or out of the branch drawer must
-- post to the branch's open cash session. Migration 0014 enforced this for
-- staff payments/refunds (record_staff_payment); this migration closes the
-- remaining paths:
--   * verify_rider_remittance: a cash remittance can only be verified while a
--     cash session is open (previously the cash-in movement was skipped).
--   * pay_riders: rider fee payouts can only be paid while a cash session is
--     open (previously the payout was saved without a cash-out movement).
--   * verify_payment: if a submitted payment uses the Cash method, it requires
--     an open session, links the session and writes a cash movement (defense in
--     depth; customer online submission already excludes Cash).

create or replace function public.verify_payment(p_payment_id uuid, p_verifier uuid)
returns public.payments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.payments%rowtype;
  v_method_code text;
  v_session_id uuid;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  if v_payment.status = 'verified' then return v_payment; end if;

  select pm.code into v_method_code
    from public.payment_methods pm
   where pm.id = v_payment.method_id;

  if v_method_code = 'cash' then
    select cs.id into v_session_id
      from public.cash_sessions cs
     where cs.branch_id = v_payment.branch_id and cs.status = 'open'
     order by cs.opened_at desc
     limit 1;
    if v_session_id is null then
      raise exception 'Open the cash drawer for this branch before verifying a cash payment';
    end if;
  end if;

  perform set_config('app.allow_payment_status_update', 'on', true);
  update public.payments
     set status = 'verified',
         verified_by = p_verifier,
         verified_at = now(),
         rejection_reason = null,
         cash_session_id = coalesce(v_session_id, cash_session_id)
   where id = p_payment_id
   returning * into v_payment;
  perform set_config('app.allow_payment_status_update', 'off', true);

  if v_method_code = 'cash' then
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_session_id,
      case when v_payment.kind = 'refund' then 'refund' else 'sale' end,
      case when v_payment.kind = 'refund' then -v_payment.amount else v_payment.amount end,
      'payment',
      v_payment.id,
      p_verifier
    );
  end if;

  perform public.recalc_order_totals(v_payment.order_id);
  return v_payment;
end;
$$;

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
    if v_session_id is null then
      raise exception 'Open the cash drawer for this branch before verifying a cash rider remittance';
    end if;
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
  if v_session_id is null then
    raise exception 'Open the cash drawer for this branch before paying rider fees';
  end if;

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

  insert into public.cash_movements (
    session_id, type, amount, ref_type, ref_id, created_by
  ) values (
    v_session_id, 'rider_payout', -v_total, 'rider_payout', v_payout.id, p_actor
  );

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
