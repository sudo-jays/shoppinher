-- MVP-3 step 14: rider registry/dispatch, delivery claim stubs and rider payouts.
--
-- Also creates the `cash_sessions` / `cash_movements` tables described in
-- DESIGN §11.2 so a rider payout can record its cash-out hook atomically in the
-- branch's open session. The full cash drawer, expense and cash-advance UI lives
-- in step 15 and builds on these tables.

create table public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  status text not null default 'open' check (status in ('open','closed')),
  opened_at timestamptz not null default now(),
  opened_by uuid references public.staff_profiles(user_id) on delete set null,
  opening_cash numeric(12,2) not null default 0 check (opening_cash >= 0),
  closed_at timestamptz,
  closed_by uuid references public.staff_profiles(user_id) on delete set null,
  counted_cash numeric(12,2) check (counted_cash is null or counted_cash >= 0),
  expected_cash numeric(12,2),
  variance numeric(12,2),
  variance_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create unique index cash_sessions_one_open_per_branch_idx
  on public.cash_sessions (branch_id)
  where status = 'open';

create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.cash_sessions(id) on delete restrict,
  type text not null check (type in (
    'sale','refund','expense','purchase','rider_payout','owner_withdrawal',
    'owner_cash_in','staff_advance','staff_advance_repayment','adjustment','void'
  )),
  amount numeric(12,2) not null,
  ref_type text,
  ref_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index cash_movements_session_id_idx on public.cash_movements (session_id);

create table public.rider_payouts (
  id uuid primary key default gen_random_uuid(),
  payout_no text not null unique,
  rider_id uuid not null references public.riders(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  mode text not null check (mode in ('on_the_spot','end_of_day')),
  total numeric(12,2) not null check (total >= 0),
  paid_at timestamptz not null default now(),
  paid_by uuid references public.staff_profiles(user_id) on delete set null,
  cash_session_id uuid references public.cash_sessions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index rider_payouts_rider_id_idx on public.rider_payouts (rider_id, paid_at desc);
create index rider_payouts_branch_id_idx on public.rider_payouts (branch_id, paid_at desc);

alter table public.deliveries
  add constraint deliveries_rider_payout_id_fkey
  foreign key (rider_payout_id) references public.rider_payouts(id) on delete set null;

create index deliveries_rider_id_idx on public.deliveries (rider_id)
  where rider_id is not null;
create index deliveries_rider_payout_id_idx on public.deliveries (rider_payout_id)
  where rider_payout_id is not null;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- FR-DLV-04/05: assign or reassign a rider/courier atomically. The DL control
-- number is issued on the first assignment and never changes afterwards.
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
  v_courier_name text := nullif(btrim(coalesce(p_courier_name, '')), '');
  v_courier_ref text := nullif(btrim(coalesce(p_courier_ref, '')), '');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.fulfillment_type <> 'delivery' then
    raise exception 'Only delivery orders can have a carrier';
  end if;
  if v_order.status in ('completed', 'cancelled', 'expired') then
    raise exception 'Carrier cannot be changed on a completed or cancelled order';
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
    raise exception 'This delivery has already been paid; carrier cannot be changed';
  end if;
  v_control := v_delivery.control_no;
  if v_control is null then
    select public.next_code('DL', null, 'DL', 3) into v_control;
  end if;
  v_fee := coalesce(v_fee, v_delivery.rider_fee);

  update public.deliveries set
    carrier_type = p_carrier_type,
    rider_id = case when p_carrier_type = 'rider' then p_rider_id else null end,
    courier_name = case when p_carrier_type = 'courier' then v_courier_name else null end,
    courier_ref = case when p_carrier_type = 'courier' then v_courier_ref else null end,
    control_no = v_control,
    rider_fee = v_fee,
    status = case when status = 'pending' then 'assigned' else status end
  where id = v_delivery.id
  returning * into v_delivery;

  insert into public.order_events (order_id, type, to_value, note, actor_kind, actor_user_id)
  values (
    p_order_id,
    'carrier_assigned',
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

-- FR-DLV-07/08/09: pay one rider for one or more delivered, unpaid deliveries
-- in a single atomic payout. Guards against double payment and mixed riders or
-- branches; links to the branch's open cash session when one exists.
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

  -- Lock rows in a deterministic order so concurrent requests cannot double-pay.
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
      raise exception 'Assign a carrier first so the delivery has a control number';
    end if;
    if v_delivery.status <> 'delivered' then
      raise exception 'Mark delivery % as delivered before paying the rider',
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

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger trg_riders_audit after insert or update or delete on public.riders
  for each row execute function public.audit_trigger('id');

create trigger trg_cash_sessions_updated_at before update on public.cash_sessions
  for each row execute function public.set_updated_at();
create trigger trg_cash_sessions_audit after insert or update or delete on public.cash_sessions
  for each row execute function public.audit_trigger('id');

create trigger trg_cash_movements_no_mutation before update or delete on public.cash_movements
  for each row execute function public.prevent_ledger_mutation();
create trigger trg_cash_movements_audit after insert on public.cash_movements
  for each row execute function public.audit_trigger('id');

create trigger trg_rider_payouts_updated_at before update on public.rider_payouts
  for each row execute function public.set_updated_at();
create trigger trg_rider_payouts_audit after insert or update or delete on public.rider_payouts
  for each row execute function public.audit_trigger('id');
