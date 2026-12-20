-- MVP-2 steps 8–9: customers, orders, order items, payments, payment methods.

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (btrim(full_name) <> ''),
  mobile text,
  email text,
  email_verified_at timestamptz,
  fb_name text,
  fb_profile_url text,
  notes text,
  privacy_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create unique index customers_mobile_key on public.customers (mobile) where mobile is not null;
create index customers_email_idx on public.customers (lower(email));

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  branch_id uuid not null references public.branches(id) on delete restrict,
  source text not null check (source in ('website','facebook','walk_in','phone','other')),
  customer_id uuid references public.customers(id) on delete set null,
  status text not null default 'confirmed' check (status in (
    'quote_pending','quoted','awaiting_payment','confirmed','in_production','ready',
    'out_for_delivery','completed','cancelled','expired'
  )),
  payment_status text not null default 'unpaid' check (payment_status in (
    'unpaid','partially_paid','paid','overpaid','refunded'
  )),
  fulfillment_type text not null check (fulfillment_type in ('pickup','delivery')),
  fulfillment_date date not null,
  slot_id uuid references public.time_slots(id) on delete set null,
  shelf_no text,
  tag_printed_at timestamptz,
  tag_outdated boolean not null default false,
  recipient_name text,
  recipient_mobile text,
  card_message text,
  special_instructions text,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_total numeric(12,2) not null default 0 check (discount_total >= 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  delivery_fee_status text not null default 'not_applicable' check (delivery_fee_status in ('not_applicable','pending','set')),
  other_charges numeric(12,2) not null default 0 check (other_charges >= 0),
  total numeric(12,2) not null default 0 check (total >= 0),
  amount_paid numeric(12,2) not null default 0,
  balance numeric(12,2) not null default 0,
  min_payment_required numeric(12,2) not null default 0 check (min_payment_required >= 0),
  tracking_token text not null unique,
  expires_at timestamptz,
  confirmed_at timestamptz,
  ready_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  refund_due boolean not null default false,
  fb_conversation_url text,
  internal_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index orders_branch_date_idx on public.orders (branch_id, fulfillment_date);
create index orders_status_idx on public.orders (status);
create index orders_customer_id_idx on public.orders (customer_id);
create index orders_created_at_idx on public.orders (created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_name_snap text not null,
  variant_name_snap text not null,
  sku_snap text not null,
  qty numeric(12,3) not null check (qty > 0),
  catalog_price numeric(12,2) not null check (catalog_price >= 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  override_reason text check (override_reason is null or override_reason in (
    'discount','promo','regular_customer','damaged','negotiated','other'
  )),
  override_note text,
  line_total numeric(12,2) not null default 0 check (line_total >= 0),
  unit_cost_snap numeric(12,2) not null default 0 check (unit_cost_snap >= 0),
  fulfillment_mode text not null default 'made_to_order' check (fulfillment_mode in ('made_to_order','from_unit','counted')),
  product_unit_id uuid references public.product_units(id) on delete set null,
  is_custom boolean not null default false,
  customization_notes text,
  item_status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  check (unit_price <= catalog_price * 10)
);

create index order_items_order_id_idx on public.order_items (order_id);
create index order_items_variant_id_idx on public.order_items (variant_id);

create table public.order_item_addons (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  addon_variant_id uuid not null references public.product_variants(id) on delete restrict,
  qty numeric(12,3) not null check (qty > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost_snap numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.order_item_options (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  option_id uuid references public.options(id) on delete set null,
  option_name_snap text not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.order_item_materials (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete restrict,
  qty numeric(12,3) not null check (qty >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  unique (order_item_id, material_id)
);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null,
  owner_id uuid not null,
  path text not null,
  kind text not null check (kind in ('reference','payment_proof','delivery_proof','expense_receipt','checklist_photo')),
  uploaded_by uuid references public.staff_profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);

create index attachments_owner_idx on public.attachments (owner_type, owner_id);

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  type text not null,
  from_value text,
  to_value text,
  note text,
  actor_kind text not null default 'staff' check (actor_kind in ('staff','customer','system')),
  actor_user_id uuid references public.staff_profiles(user_id) on delete set null,
  at timestamptz not null default now()
);

create index order_events_order_id_idx on public.order_events (order_id, at);

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  account_name text,
  account_no_masked text,
  qr_image_path text,
  instructions text,
  available_online boolean not null default false,
  available_in_store boolean not null default true,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  payment_no text not null unique,
  order_id uuid not null references public.orders(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  method_id uuid not null references public.payment_methods(id) on delete restrict,
  kind text not null default 'payment' check (kind in ('payment','refund')),
  amount numeric(12,2) not null check (amount > 0),
  reference_no text,
  paid_at timestamptz not null default now(),
  status text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  submitted_by_kind text not null default 'staff' check (submitted_by_kind in ('staff','customer')),
  submitted_by_user_id uuid references public.staff_profiles(user_id) on delete set null,
  verified_by uuid references public.staff_profiles(user_id) on delete set null,
  verified_at timestamptz,
  rejection_reason text,
  cash_session_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index payments_order_id_idx on public.payments (order_id);
create index payments_reference_no_idx on public.payments (reference_no);
create index payments_status_idx on public.payments (status);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

create or replace function public.assign_shelf_code(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_letter text;
  v_next integer;
  v_code text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.shelf_no is not null and v_order.shelf_no <> '' then
    return v_order.shelf_no;
  end if;

  select letter into v_letter from public.time_slots where id = v_order.slot_id;
  if v_letter is null then
    v_letter := 'A';
  end if;

  select coalesce(max(nullif(split_part(shelf_no, '-', 2), '')::int), 0) + 1
    into v_next
    from public.orders
    where branch_id = v_order.branch_id
      and fulfillment_date = v_order.fulfillment_date
      and shelf_no ~ '^[A-Z]-[0-9]+$';

  v_code := v_letter || '-' || lpad(v_next::text, 2, '0');
  update public.orders set shelf_no = v_code where id = p_order_id;
  return v_code;
end;
$$;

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

  return v_order;
end;
$$;

-- Payment status changes go through these SECURITY DEFINER functions.
create or replace function public.verify_payment(p_payment_id uuid, p_verifier uuid)
returns public.payments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.payments%rowtype;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  if v_payment.status = 'verified' then return v_payment; end if;
  perform set_config('app.allow_payment_status_update', 'on', true);
  update public.payments
     set status = 'verified', verified_by = p_verifier, verified_at = now(), rejection_reason = null
   where id = p_payment_id
   returning * into v_payment;
  perform set_config('app.allow_payment_status_update', 'off', true);
  perform public.recalc_order_totals(v_payment.order_id);
  return v_payment;
end;
$$;

create or replace function public.reject_payment(p_payment_id uuid, p_verifier uuid, p_reason text)
returns public.payments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.payments%rowtype;
begin
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Rejection reason is required';
  end if;
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  perform set_config('app.allow_payment_status_update', 'on', true);
  update public.payments
     set status = 'rejected', verified_by = p_verifier, verified_at = now(), rejection_reason = p_reason
   where id = p_payment_id
   returning * into v_payment;
  perform set_config('app.allow_payment_status_update', 'off', true);
  perform public.recalc_order_totals(v_payment.order_id);
  return v_payment;
end;
$$;

create or replace function public.guard_payment_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Payments cannot be deleted; reverse with a refund instead';
  end if;
  if current_setting('app.allow_payment_status_update', true) is distinct from 'on' then
    raise exception 'Payments are immutable; use verify_payment/reject_payment or record a refund';
  end if;
  return NEW;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger trg_customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();
create trigger trg_customers_audit after insert or update or delete on public.customers
  for each row execute function public.audit_trigger('id');

create trigger trg_orders_updated_at before update on public.orders
  for each row execute function public.set_updated_at();
create trigger trg_orders_audit after insert or update or delete on public.orders
  for each row execute function public.audit_trigger('id');

create trigger trg_order_items_updated_at before update on public.order_items
  for each row execute function public.set_updated_at();
create trigger trg_order_items_audit after insert or update or delete on public.order_items
  for each row execute function public.audit_trigger('id');

create trigger trg_order_item_materials_updated_at before update on public.order_item_materials
  for each row execute function public.set_updated_at();

create trigger trg_payment_methods_updated_at before update on public.payment_methods
  for each row execute function public.set_updated_at();
create trigger trg_payment_methods_audit after insert or update or delete on public.payment_methods
  for each row execute function public.audit_trigger('id');

create trigger trg_payments_guard
  before update or delete on public.payments
  for each row execute function public.guard_payment_mutation();
create trigger trg_payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();
create trigger trg_payments_audit after insert or update on public.payments
  for each row execute function public.audit_trigger('id');

-- ---------------------------------------------------------------------------
-- Seed payment methods (Appendix A.4 / D-08)
-- ---------------------------------------------------------------------------

insert into public.payment_methods (code, name, available_online, available_in_store, sort_order) values
  ('cash', 'Cash', false, true, 1),
  ('gcash', 'GCash', true, true, 2),
  ('maribank', 'Maribank', true, true, 3),
  ('bdo', 'BDO', true, true, 4)
on conflict (code) do nothing;
