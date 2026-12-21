-- Rider portal (rider.shoppinher.app), rider delivery workflow and COD remittance.
--
-- Adds rider PIN/session access (no staff accounts for riders), delivery proof +
-- collected-cash tracking, rider remittances (cash/transfer) with staff
-- verification, and rider-actor audit/event support.

-- ---------------------------------------------------------------------------
-- Rider access: PIN + opaque rider sessions
-- ---------------------------------------------------------------------------

alter table public.riders
  add column if not exists pin_hash text,
  add column if not exists pin_set_at timestamptz,
  add column if not exists pin_failed_attempts integer not null default 0 check (pin_failed_attempts >= 0),
  add column if not exists pin_locked_until timestamptz;

create table public.rider_sessions (
  token_hash text primary key,
  rider_id uuid not null references public.riders(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index rider_sessions_rider_id_idx on public.rider_sessions (rider_id);
create index rider_sessions_expires_at_idx on public.rider_sessions (expires_at);

-- Keep RP/RM reserved in the catalog categories constraint (RP added with step 14).
alter table public.categories drop constraint if exists categories_code_check;
alter table public.categories
  add constraint categories_code_check
  check (code ~ '^[A-Z]{2}$' and code not in ('SH','DL','PU','PY','CA','TR','SL','RP','RM'));

-- ---------------------------------------------------------------------------
-- Audit/events: allow rider actor and redact PIN hashes
-- ---------------------------------------------------------------------------

alter table public.audit_log
  add column if not exists actor_rider_id uuid references public.riders(id) on delete set null;
alter table public.audit_log drop constraint if exists audit_log_actor_kind_check;
alter table public.audit_log
  add constraint audit_log_actor_kind_check
  check (actor_kind in ('staff','customer','system','rider'));

alter table public.order_events
  add column if not exists actor_rider_id uuid references public.riders(id) on delete set null;
alter table public.order_events drop constraint if exists order_events_actor_kind_check;
alter table public.order_events
  add constraint order_events_actor_kind_check
  check (actor_kind in ('staff','customer','system','rider'));

alter table public.scan_log
  add column if not exists rider_id uuid references public.riders(id) on delete set null;
create index if not exists scan_log_rider_id_idx on public.scan_log (rider_id, created_at desc);

create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pk_cols text[];
  v_row jsonb;
  v_old jsonb;
  v_new jsonb;
  v_row_id text;
  v_actor_user_id uuid;
  v_actor_rider_id uuid;
  v_actor_kind text;
  v_branch_id uuid;
  v_reason text;
begin
  if TG_OP = 'DELETE' then
    v_old := to_jsonb(OLD);
    v_row := v_old;
  elsif TG_OP = 'UPDATE' then
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_row := v_new;
  else
    v_new := to_jsonb(NEW);
    v_row := v_new;
  end if;

  v_pk_cols := string_to_array(coalesce(nullif(TG_ARGV[0], ''), 'id'), ',');
  select string_agg(v_row ->> btrim(col), ':' order by ord)
    into v_row_id
    from unnest(v_pk_cols) with ordinality as c(col, ord);

  -- Redact secrets from audit snapshots.
  v_old := v_old - 'password_hash' - 'pin_hash' - 'token_hash';
  v_new := v_new - 'password_hash' - 'pin_hash' - 'token_hash';

  begin
    v_actor_user_id := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  exception when others then
    v_actor_user_id := null;
  end;

  begin
    v_actor_rider_id := nullif(current_setting('app.actor_rider_id', true), '')::uuid;
  exception when others then
    v_actor_rider_id := null;
  end;

  v_actor_kind := coalesce(nullif(current_setting('app.actor_kind', true), ''), 'system');
  if v_actor_kind not in ('staff', 'customer', 'system', 'rider') then
    v_actor_kind := 'system';
  end if;

  begin
    v_branch_id := nullif(current_setting('app.branch_id', true), '')::uuid;
  exception when others then
    v_branch_id := null;
  end;

  if v_branch_id is null then
    begin
      v_branch_id := nullif(v_row ->> 'branch_id', '')::uuid;
    exception when others then
      v_branch_id := null;
    end;
  end if;

  v_reason := nullif(current_setting('app.reason', true), '');

  insert into public.audit_log (
    actor_user_id, actor_rider_id, actor_kind, branch_id, table_name, row_id, action,
    old_data, new_data, reason
  )
  values (
    v_actor_user_id, v_actor_rider_id, v_actor_kind, v_branch_id, TG_TABLE_NAME, v_row_id,
    lower(TG_OP), v_old, v_new, v_reason
  );

  if TG_OP = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;

-- ---------------------------------------------------------------------------
-- Delivery collection & proof attachments
-- ---------------------------------------------------------------------------

alter table public.deliveries
  add column if not exists collected_amount numeric(12,2) not null default 0 check (collected_amount >= 0);

create index if not exists deliveries_delivered_rider_idx
  on public.deliveries (rider_id, delivered_at desc)
  where status = 'delivered';

alter table public.attachments
  add column if not exists uploaded_by_rider_id uuid references public.riders(id) on delete set null;
alter table public.attachments drop constraint if exists attachments_kind_check;
alter table public.attachments
  add constraint attachments_kind_check
  check (kind in ('reference','payment_proof','delivery_proof','rider_remittance_proof','expense_receipt','checklist_photo'));

-- ---------------------------------------------------------------------------
-- Rider remittances
-- ---------------------------------------------------------------------------

create table public.rider_remittances (
  id uuid primary key default gen_random_uuid(),
  remittance_no text not null unique,
  rider_id uuid not null references public.riders(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  method_id uuid not null references public.payment_methods(id) on delete restrict,
  recipient_staff_id uuid references public.staff_profiles(user_id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  reference_no text,
  notes text,
  status text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  submitted_at timestamptz not null default now(),
  verified_by uuid references public.staff_profiles(user_id) on delete set null,
  verified_at timestamptz,
  rejection_reason text,
  cash_session_id uuid references public.cash_sessions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index rider_remittances_rider_id_idx on public.rider_remittances (rider_id, submitted_at desc);
create index rider_remittances_branch_status_idx on public.rider_remittances (branch_id, status, submitted_at);
create index rider_remittances_status_idx on public.rider_remittances (status, submitted_at);

create table public.rider_remittance_items (
  id uuid primary key default gen_random_uuid(),
  remittance_id uuid not null references public.rider_remittances(id) on delete cascade,
  delivery_id uuid not null references public.deliveries(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (remittance_id, delivery_id)
);

create index rider_remittance_items_remittance_idx on public.rider_remittance_items (remittance_id);
create index rider_remittance_items_delivery_idx on public.rider_remittance_items (delivery_id);

alter table public.payments
  add column if not exists submitted_by_rider_id uuid references public.riders(id) on delete set null,
  add column if not exists rider_remittance_id uuid references public.rider_remittances(id) on delete set null;
alter table public.payments drop constraint if exists payments_submitted_by_kind_check;
alter table public.payments
  add constraint payments_submitted_by_kind_check
  check (submitted_by_kind in ('staff','customer','rider'));
create index if not exists payments_rider_remittance_id_idx on public.payments (rider_remittance_id);

-- ---------------------------------------------------------------------------
-- Functions: rider delivery workflow
-- ---------------------------------------------------------------------------

-- FR-DLV-13/16: rider scans/claims an unassigned or another rider's delivery
-- after confirming with staff. Pickup orders and courier deliveries are guarded.
create or replace function public.rider_claim_delivery(
  p_order_id uuid,
  p_rider_id uuid,
  p_confirm boolean default false
) returns public.deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rider public.riders%rowtype;
  v_order public.orders%rowtype;
  v_delivery public.deliveries%rowtype;
  v_old_rider text;
  v_control text;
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
  if v_order.status in ('cancelled', 'expired') then
    raise exception 'This order is closed';
  end if;
  if v_order.status = 'completed' then
    raise exception 'This order has already been delivered';
  end if;

  insert into public.deliveries (order_id, status, created_by)
  values (p_order_id, 'pending', null)
  on conflict (order_id) do nothing;

  select * into v_delivery from public.deliveries where order_id = p_order_id for update;
  if v_delivery.carrier_type = 'courier' then
    raise exception 'This delivery is assigned to a third-party courier — ask staff to reassign';
  end if;
  if v_delivery.carrier_type = 'rider' and v_delivery.rider_id = p_rider_id then
    return v_delivery;
  end if;
  if v_delivery.rider_pay_status = 'paid' then
    raise exception 'This delivery has already been paid — ask staff';
  end if;
  if v_delivery.rider_id is distinct from p_rider_id and not coalesce(p_confirm, false) then
    raise exception 'Confirm with staff before assigning this delivery to yourself';
  end if;

  if v_delivery.rider_id is not null then
    select full_name into v_old_rider from public.riders where id = v_delivery.rider_id;
  end if;
  v_control := v_delivery.control_no;
  if v_control is null then
    select public.next_code('DL', null, 'DL', 3) into v_control;
  end if;

  update public.deliveries set
    carrier_type = 'rider',
    rider_id = p_rider_id,
    courier_name = null,
    courier_ref = null,
    control_no = v_control,
    rider_fee = case when rider_fee = 0 then v_rider.default_fee else rider_fee end,
    status = case when status = 'pending' then 'assigned' else status end
  where id = v_delivery.id
  returning * into v_delivery;

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id, actor_rider_id
  ) values (
    p_order_id,
    'rider_claimed_delivery',
    'rider',
    case when v_old_rider is not null
      then 'Taken over from ' || v_old_rider || ' by ' || v_rider.full_name || ' (confirmed with staff)'
      else 'Assigned to ' || v_rider.full_name || ' via rider portal (confirmed with staff)'
    end,
    'rider',
    null::uuid,
    p_rider_id
  );

  return v_delivery;
end;
$$;

-- FR-DLV-13: assigned rider picks up a ready delivery (scan/start) and moves
-- the order to out_for_delivery with COD snapshot synced to the current balance.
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

-- FR-DLV-13/14: assigned rider marks the order delivered, with at least one
-- delivery proof photo and the actual cash amount collected from the recipient.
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
    completed_at = coalesce(completed_at, now())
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
      coalesce(' · received by ' || v_received_by, ''),
    'rider',
    null::uuid,
    p_rider_id
  );

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Functions: rider remittances
-- ---------------------------------------------------------------------------

create or replace function public.submit_rider_remittance(
  p_rider_id uuid,
  p_delivery_ids uuid[],
  p_method_id uuid,
  p_recipient_staff_id uuid,
  p_reference_no text,
  p_notes text
) returns public.rider_remittances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rider public.riders%rowtype;
  v_method public.payment_methods%rowtype;
  v_delivery public.deliveries%rowtype;
  v_order public.orders%rowtype;
  v_remittance public.rider_remittances%rowtype;
  v_count integer;
  v_distinct_count integer;
  v_branch_id uuid;
  v_total numeric(12,2) := 0;
  v_first boolean := true;
  v_remittance_no text;
  v_order_ids uuid[] := array[]::uuid[];
  v_reference_no text := nullif(btrim(coalesce(p_reference_no, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_recipient_name text := null;
begin
  select * into v_rider from public.riders where id = p_rider_id and is_active;
  if not found then
    raise exception 'Rider not found or inactive';
  end if;
  if p_delivery_ids is null or array_length(p_delivery_ids, 1) is null then
    raise exception 'Select at least one delivery to remit';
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

  select * into v_method
    from public.payment_methods
   where id = p_method_id and is_active;
  if not found then
    raise exception 'Choose a valid remittance method';
  end if;

  if v_method.code = 'cash' then
    if p_recipient_staff_id is null then
      raise exception 'Choose the staff member who received the cash';
    end if;
    select full_name into v_recipient_name
      from public.staff_profiles
     where user_id = p_recipient_staff_id and is_active;
    if v_recipient_name is null then
      raise exception 'Staff recipient not found or inactive';
    end if;
  else
    if v_reference_no is null then
      raise exception 'Enter the transfer reference number';
    end if;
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
    if v_delivery.carrier_type <> 'rider' or v_delivery.rider_id <> p_rider_id then
      raise exception 'Delivery % does not belong to you',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;
    if v_delivery.status <> 'delivered' then
      raise exception 'Delivery % is not delivered yet',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;
    if v_delivery.collected_amount <= 0 then
      raise exception 'Delivery % has no collected cash to remit',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;
    if exists (
      select 1
        from public.rider_remittance_items ri
        join public.rider_remittances r on r.id = ri.remittance_id
       where ri.delivery_id = v_delivery.id
         and r.status in ('submitted', 'verified')
    ) then
      raise exception 'Delivery % is already submitted for remittance or already remitted',
        coalesce(v_delivery.control_no, v_delivery.id::text);
    end if;

    if v_first then
      v_branch_id := v_order.branch_id;
      v_first := false;
    elsif v_order.branch_id <> v_branch_id then
      raise exception 'Select deliveries from one branch per remittance';
    end if;

    if v_method.code = 'cash' then
      if not exists (
        select 1
          from public.staff_branches sb
          join public.staff_roles sr on sr.user_id = sb.user_id
         where sb.user_id = p_recipient_staff_id
           and sb.branch_id = v_order.branch_id
           and sr.role in ('owner', 'cashier')
      ) then
        raise exception 'The selected staff member does not handle cash at this branch';
      end if;
    end if;

    v_total := v_total + v_delivery.collected_amount;
    v_order_ids := array_append(v_order_ids, v_order.id);
  end loop;

  v_total := round(v_total, 2);
  select public.next_code('RM', null, 'RM', 3) into v_remittance_no;

  insert into public.rider_remittances (
    remittance_no, rider_id, branch_id, method_id, recipient_staff_id,
    amount, reference_no, notes, status, submitted_at
  ) values (
    v_remittance_no, p_rider_id, v_branch_id, p_method_id,
    case when v_method.code = 'cash' then p_recipient_staff_id else null end,
    v_total, v_reference_no, v_notes, 'submitted', now()
  )
  returning * into v_remittance;

  insert into public.rider_remittance_items (remittance_id, delivery_id, amount)
  select v_remittance.id, d.id, d.collected_amount
    from public.deliveries d
   where d.id = any(p_delivery_ids);

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id, actor_rider_id
  )
  select distinct t.order_id, 'rider_remittance_submitted', v_remittance_no,
         v_method.name || ' · ₱' || to_char(v_total, 'FM999999990.00') ||
         case when v_method.code = 'cash'
           then ' · to ' || coalesce(v_recipient_name, 'staff')
           else ' · ref ' || coalesce(v_reference_no, '')
         end || ' · awaiting verification',
         'rider', null::uuid, p_rider_id
    from unnest(v_order_ids) as t(order_id);

  return v_remittance;
end;
$$;

create or replace function public.guard_rider_remittance_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Rider remittances cannot be deleted';
  end if;
  if current_setting('app.allow_remittance_status_update', true) is distinct from 'on' then
    raise exception 'Rider remittances are immutable; verify or reject through the payment workflow';
  end if;
  return NEW;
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

create or replace function public.reject_rider_remittance(
  p_remittance_id uuid,
  p_reviewer uuid,
  p_reason text
) returns public.rider_remittances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rem public.rider_remittances%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_reason is null then
    raise exception 'Rejection reason is required';
  end if;
  select * into v_rem from public.rider_remittances where id = p_remittance_id for update;
  if not found then
    raise exception 'Remittance not found';
  end if;
  if v_rem.status = 'verified' then
    raise exception 'Verified remittances cannot be rejected';
  end if;
  if v_rem.status = 'rejected' then
    return v_rem;
  end if;

  perform set_config('app.allow_remittance_status_update', 'on', true);
  update public.rider_remittances set
    status = 'rejected',
    verified_by = p_reviewer,
    verified_at = now(),
    rejection_reason = v_reason
  where id = p_remittance_id
  returning * into v_rem;
  perform set_config('app.allow_remittance_status_update', 'off', true);

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id
  )
  select distinct o.id, 'rider_remittance_rejected', v_rem.remittance_no, v_reason,
         'staff', p_reviewer
    from public.rider_remittance_items ri
    join public.deliveries d on d.id = ri.delivery_id
    join public.orders o on o.id = d.order_id
   where ri.remittance_id = p_remittance_id;

  return v_rem;
end;
$$;

-- Replace pay_riders (step 14) with an extra cash-custody guard: do not pay a
-- rider fee while that rider still holds unremitted COD cash collections.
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

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger trg_rider_remittances_updated_at before update on public.rider_remittances
  for each row execute function public.set_updated_at();
create trigger trg_rider_remittances_guard
  before update or delete on public.rider_remittances
  for each row execute function public.guard_rider_remittance_mutation();
create trigger trg_rider_remittances_audit
  after insert or update or delete on public.rider_remittances
  for each row execute function public.audit_trigger('id');

create trigger trg_rider_remittance_items_no_mutation
  before update or delete on public.rider_remittance_items
  for each row execute function public.prevent_ledger_mutation();
create trigger trg_rider_remittance_items_audit
  after insert on public.rider_remittance_items
  for each row execute function public.audit_trigger('id');
