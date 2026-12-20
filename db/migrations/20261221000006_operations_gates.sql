-- MVP-2 steps 10–12: status gates, consumption, deliveries, print/scan logs.

alter table public.orders add column if not exists balance_requested_at timestamptz;

create table public.gate_overrides (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  gate text not null,
  reason text not null check (btrim(reason) <> ''),
  user_id uuid references public.staff_profiles(user_id) on delete set null,
  at timestamptz not null default now()
);

create index gate_overrides_order_id_idx on public.gate_overrides (order_id);

create table public.capacity_rules (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  date date not null,
  slot_id uuid not null references public.time_slots(id) on delete cascade,
  max_orders integer not null check (max_orders >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  unique (branch_id, date, slot_id)
);

create table public.riders (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (btrim(full_name) <> ''),
  mobile text,
  plate_no text,
  photo_path text,
  default_fee numeric(12,2) not null default 0 check (default_fee >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.delivery_fee_presets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  customer_fee numeric(12,2) not null default 0 check (customer_fee >= 0),
  rider_fee numeric(12,2) not null default 0 check (rider_fee >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  control_no text unique,
  carrier_type text check (carrier_type is null or carrier_type in ('rider','courier')),
  rider_id uuid references public.riders(id) on delete set null,
  courier_name text,
  courier_ref text,
  address_line text,
  barangay text,
  municipality text,
  landmark text,
  lat numeric(9,6),
  lng numeric(9,6),
  status text not null default 'pending' check (status in ('pending','assigned','out_for_delivery','delivered','failed')),
  cod_amount numeric(12,2) not null default 0 check (cod_amount >= 0),
  rider_fee numeric(12,2) not null default 0 check (rider_fee >= 0),
  rider_pay_status text not null default 'unpaid' check (rider_pay_status in ('unpaid','paid')),
  rider_payout_id uuid,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  received_by text,
  proof_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.print_log (
  id uuid primary key default gen_random_uuid(),
  document text not null,
  object_type text,
  object_id uuid,
  copies integer not null default 1 check (copies > 0),
  is_reprint boolean not null default false,
  printed_by uuid references public.staff_profiles(user_id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  created_at timestamptz not null default now()
);

create index print_log_created_at_idx on public.print_log (created_at desc);

create table public.scan_log (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  context text,
  result text,
  user_id uuid references public.staff_profiles(user_id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  created_at timestamptz not null default now()
);

create index scan_log_created_at_idx on public.scan_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Functions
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
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'Order not found'; end if;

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
      continue;
    end if;

    for v_mat in
      select oim.material_id, oim.qty, m.unit_cost
      from public.order_item_materials oim
      join public.materials m on m.id = oim.material_id
      where oim.order_item_id = v_item.id and oim.qty > 0
    loop
      insert into public.material_movements (
        branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
      ) values (
        v_order.branch_id, v_mat.material_id, 'consumption', -v_mat.qty, v_mat.unit_cost,
        'order_item', v_item.id, 'Consumed when order item became Ready', p_actor
      );
    end loop;

    update public.order_items set item_status = 'ready' where id = v_item.id;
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
    elsif v_order.balance <> 0 then
      v_gate := 'balance';
      v_gate_msg := 'Balance must be zero before dispatch';
    elsif not v_has_delivery or (
      v_delivery.carrier_type is null and coalesce(v_delivery.courier_name, '') = ''
    ) then
      v_gate := 'carrier';
      v_gate_msg := 'Assign a rider or courier before dispatch';
    end if;
  elsif p_to = 'completed' and v_from = 'ready' then
    if v_order.balance <> 0 then
      v_gate := 'balance';
      v_gate_msg := 'Balance must be zero before completing a pickup';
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
    if v_gate = 'balance' and p_to = 'out_for_delivery' then
      -- Owner/cashier gate override: unpaid balance becomes COD on the delivery.
      insert into public.deliveries (order_id, cod_amount, created_by)
      values (p_order_id, v_order.balance, p_actor)
      on conflict (order_id) do update set cod_amount = excluded.cod_amount;
    end if;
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
      status = 'out_for_delivery', dispatched_at = coalesce(dispatched_at, now())
    where order_id = p_order_id;
  end if;
  if p_to = 'ready' and v_from = 'out_for_delivery' then
    update public.deliveries set status = 'failed' where order_id = p_order_id;
  end if;

  insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind, actor_user_id)
  values (
    p_order_id, 'status_changed', v_from, p_to,
    case when v_gate is not null then 'Override: ' || v_reason else v_reason end,
    'staff', p_actor
  );

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger trg_capacity_rules_updated_at before update on public.capacity_rules
  for each row execute function public.set_updated_at();
create trigger trg_riders_updated_at before update on public.riders
  for each row execute function public.set_updated_at();
create trigger trg_delivery_fee_presets_updated_at before update on public.delivery_fee_presets
  for each row execute function public.set_updated_at();
create trigger trg_deliveries_updated_at before update on public.deliveries
  for each row execute function public.set_updated_at();
create trigger trg_deliveries_audit after insert or update or delete on public.deliveries
  for each row execute function public.audit_trigger('id');
create trigger trg_gate_overrides_audit after insert or update or delete on public.gate_overrides
  for each row execute function public.audit_trigger('id');
