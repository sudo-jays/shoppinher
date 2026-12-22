-- Phase 3 (D-78): custom orders & quotes (FR-CUS-01..06).
--
-- * quotes table (versioned, immutable sent quotes, accepted version locks lines)
-- * custom request intake (place_custom_request) creates quote_pending order
--   with unpriced draft lines, options snapshot, reference photos and fulfillment
-- * staff quote send/resend with final pricing + delivery fee + expiry + email
-- * customer quote response (accept / request changes / decline) on tracker
-- * expire_quotes() job for expired sent quotes
-- * owner-configured option groups seeded with the standard customization groups
-- * guardrails: payments blocked while quote is open, direct status shortcuts
--   removed, accepted quote lines/materials/reference locked, zero-price lines
--   only allowed while quote_pending.

-- ---------------------------------------------------------------------------
-- 1. Quotes schema
-- ---------------------------------------------------------------------------

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  version integer not null check (version >= 1),
  items_total numeric(12,2) not null check (items_total >= 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  total numeric(12,2) not null check (total >= 0),
  message text,
  status text not null default 'sent' check (status in (
    'draft', 'sent', 'accepted', 'changes_requested', 'declined', 'expired', 'superseded'
  )),
  items_snapshot jsonb not null default '[]'::jsonb,
  sent_at timestamptz,
  expires_at timestamptz,
  responded_at timestamptz,
  response_note text,
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, version)
);

create index if not exists quotes_order_id_idx on public.quotes (order_id, version desc);
create index if not exists quotes_status_expires_idx on public.quotes (status, expires_at);

create trigger trg_quotes_updated_at
  before update on public.quotes
  for each row execute function public.set_updated_at();
create trigger trg_quotes_audit
  after insert or update or delete on public.quotes
  for each row execute function public.audit_trigger('id');

alter table public.orders
  add column if not exists accepted_quote_id uuid references public.quotes(id) on delete set null;

alter table public.order_items
  add column if not exists locked_by_quote_id uuid references public.quotes(id) on delete set null;

-- Custom quote lines are priced by staff (not catalog) and build-your-own
-- lines have a zero catalog price. Relax only the DB price checks; application
-- rules and the guard trigger below still enforce positive prices outside a
-- quote draft, and the old 10x catalog cap is removed because custom quotes are
-- intentionally priced by the florist/owner.
do $$
declare
  r record;
begin
  for r in
    select conname
      from pg_constraint
     where conrelid = 'public.order_items'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%catalog_price%10%'
  loop
    execute format('alter table public.order_items drop constraint %I', r.conname);
  end loop;
end;
$$;

alter table public.order_items drop constraint if exists order_items_unit_price_check;

alter table public.order_items
  add constraint order_items_unit_price_nonneg_check check (unit_price >= 0);

-- ---------------------------------------------------------------------------
-- 2. Guard triggers (root-cause invariants)
-- ---------------------------------------------------------------------------

-- Sent quote rows are immutable records; only status/response fields change
-- through the quote functions.
create or replace function public.quotes_guard_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Quotes cannot be deleted';
  end if;
  if NEW.order_id <> OLD.order_id
     or NEW.version <> OLD.version
     or NEW.items_total <> OLD.items_total
     or NEW.delivery_fee <> OLD.delivery_fee
     or NEW.total <> OLD.total
     or NEW.message is distinct from OLD.message
     or NEW.items_snapshot is distinct from OLD.items_snapshot
     or NEW.sent_at is distinct from OLD.sent_at
     or NEW.expires_at is distinct from OLD.expires_at
     or NEW.created_by is distinct from OLD.created_by then
    raise exception 'Quote details are immutable once sent';
  end if;
  if NEW.status is distinct from OLD.status then
    if OLD.status in ('sent', 'draft') then
      if NEW.status not in ('accepted', 'changes_requested', 'declined', 'expired', 'superseded') then
        raise exception 'Invalid quote status transition: % → %', OLD.status, NEW.status;
      end if;
    else
      raise exception 'Responded or superseded quotes cannot change status';
    end if;
  end if;
  if OLD.status not in ('sent', 'draft')
     and (NEW.responded_at is distinct from OLD.responded_at
          or NEW.response_note is distinct from OLD.response_note) then
    raise exception 'Responded or superseded quotes cannot be edited';
  end if;
  return NEW;
end;
$$;

create trigger trg_quotes_guard_mutation
  before update or delete on public.quotes
  for each row execute function public.quotes_guard_mutation();

-- Zero/negative-priced lines are allowed only while the order is still a
-- quote_pending draft; every other order status requires a real price.
create or replace function public.order_items_price_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_status text;
begin
  if NEW.unit_price < 0 then
    raise exception 'Unit price must be greater than 0';
  end if;
  if NEW.unit_price = 0 then
    select status into v_status from public.orders where id = NEW.order_id;
    if v_status is distinct from 'quote_pending' then
      raise exception 'Unit price must be greater than 0';
    end if;
  end if;
  -- Keep line_total consistent with qty × unit_price on every write.
  NEW.line_total := round(NEW.qty * NEW.unit_price, 2);
  return NEW;
end;
$$;

create trigger trg_order_items_price_guard
  before insert or update of unit_price, qty, order_id on public.order_items
  for each row execute function public.order_items_price_guard();

-- Accepted quote lines (pricing/description/identity) cannot be changed or
-- removed; fulfillment fields (item_status, unit link) remain editable.
create or replace function public.order_items_lock_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    if OLD.locked_by_quote_id is not null then
      raise exception 'Accepted quote lines are locked and cannot be removed';
    end if;
    return OLD;
  end if;
  if OLD.locked_by_quote_id is not null then
    if NEW.locked_by_quote_id is distinct from OLD.locked_by_quote_id
       or NEW.order_id <> OLD.order_id
       or NEW.variant_id is distinct from OLD.variant_id
       or NEW.product_name_snap <> OLD.product_name_snap
       or NEW.variant_name_snap <> OLD.variant_name_snap
       or NEW.sku_snap <> OLD.sku_snap
       or NEW.qty <> OLD.qty
       or NEW.catalog_price <> OLD.catalog_price
       or NEW.unit_price <> OLD.unit_price

       or NEW.line_total <> OLD.line_total
       or NEW.customization_notes is distinct from OLD.customization_notes
       or NEW.voided_at is distinct from OLD.voided_at then
      raise exception 'Accepted quote lines are locked';
    end if;
  end if;
  return NEW;
end;
$$;

create trigger trg_order_items_lock_guard
  before update or delete on public.order_items
  for each row execute function public.order_items_lock_guard();

-- Recipe/material edits for accepted quote lines are locked too.
create or replace function public.order_item_materials_lock_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_item_id uuid;
  v_locked uuid;
begin
  v_item_id := case when TG_OP = 'DELETE' then OLD.order_item_id else NEW.order_item_id end;
  select locked_by_quote_id into v_locked from public.order_items where id = v_item_id;
  if v_locked is not null then
    raise exception 'Accepted quote recipe lines are locked';
  end if;
  return case when TG_OP = 'DELETE' then OLD else NEW end;
end;
$$;

create trigger trg_order_item_materials_lock_guard
  before insert or update or delete on public.order_item_materials
  for each row execute function public.order_item_materials_lock_guard();

-- Payments cannot be submitted or recorded while an order is still in quote
-- stages (quote_pending / quoted).
create or replace function public.payments_block_quote_status()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_status text;
begin
  select status into v_status from public.orders where id = NEW.order_id;
  if v_status in ('quote_pending', 'quoted') then
    raise exception 'Accept the quote before recording or submitting a payment';
  end if;
  return NEW;
end;
$$;

create trigger trg_payments_block_quote_status
  before insert or update of status, order_id on public.payments
  for each row execute function public.payments_block_quote_status();

-- ---------------------------------------------------------------------------
-- 3. Default option groups (owner can edit/deactivate in Admin → Storefront)
-- ---------------------------------------------------------------------------

do $$
declare
  v_group uuid;
begin
  if not exists (select 1 from public.option_groups) then
    insert into public.option_groups (name, input_type, is_required, sort_order)
    values ('Main flower', 'single', true, 1)
    returning id into v_group;
    insert into public.options (group_id, name, material_id, sort_order)
    values
      (v_group, 'Local Rose', (select id from public.materials where lower(name) = 'local rose' limit 1), 1),
      (v_group, 'Carnation', (select id from public.materials where lower(name) = 'carnations' limit 1), 2),
      (v_group, 'China Rose', (select id from public.materials where lower(name) = 'china rose' limit 1), 3),
      (v_group, 'Mums', (select id from public.materials where lower(name) = 'mums' limit 1), 4),
      (v_group, 'Lilies', (select id from public.materials where lower(name) = 'lilies' limit 1), 5),
      (v_group, 'Sunflower', (select id from public.materials where lower(name) = 'sunflower' limit 1), 6),
      (v_group, 'Mixed seasonal blooms', null, 7);

    insert into public.option_groups (name, input_type, is_required, sort_order)
    values ('Flower color', 'single', true, 2)
    returning id into v_group;
    insert into public.options (group_id, name, swatch_hex, sort_order)
    values
      (v_group, 'Red', '#D93025', 1),
      (v_group, 'Pink', '#E8127E', 2),
      (v_group, 'White', '#FFFFFF', 3),
      (v_group, 'Yellow', '#F4C430', 4),
      (v_group, 'Peach', '#F5B08A', 5),
      (v_group, 'Pastel mix', '#E6C7E8', 6),
      (v_group, 'Surprise me', null, 7);

    insert into public.option_groups (name, input_type, is_required, sort_order)
    values ('Wrapper type', 'single', true, 3)
    returning id into v_group;
    insert into public.options (group_id, name, sort_order)
    values
      (v_group, 'Plain wrapper', 1),
      (v_group, 'Printed wrapper', 2),
      (v_group, 'Butterfly wrapper', 3),
      (v_group, 'Box / vase', 4);

    insert into public.option_groups (name, input_type, is_required, sort_order)
    values ('Wrapper color', 'single', false, 4)
    returning id into v_group;
    insert into public.options (group_id, name, swatch_hex, sort_order)
    values
      (v_group, 'Black', '#111111', 1),
      (v_group, 'White', '#FFFFFF', 2),
      (v_group, 'Kraft', '#C8A97E', 3),
      (v_group, 'Pink', '#F4A6C1', 4),
      (v_group, 'Clear', '#E5E7EB', 5);

    insert into public.option_groups (name, input_type, is_required, sort_order)
    values ('Ribbon', 'single', false, 5)
    returning id into v_group;
    insert into public.options (group_id, name, sort_order)
    values
      (v_group, 'Plain ribbon', 1),
      (v_group, 'Mesh ribbon', 2),
      (v_group, 'Printed ribbon', 3),
      (v_group, 'No ribbon', 4);

    insert into public.option_groups (name, input_type, is_required, sort_order)
    values ('Fillers', 'multi', false, 6)
    returning id into v_group;
    insert into public.options (group_id, name, material_id, sort_order)
    values
      (v_group, 'Baby''s breath', (select id from public.materials where lower(name) = 'baby''s breath' limit 1), 1),
      (v_group, 'Gypsophila', (select id from public.materials where lower(name) = 'gypsophila' limit 1), 2),
      (v_group, 'Local fillers', (select id from public.materials where lower(name) = 'local fillers' limit 1), 3),
      (v_group, 'Dried fillers', (select id from public.materials where lower(name) = 'imported fillers' limit 1), 4),
      (v_group, 'Greenery / leaves', null, 5);

    insert into public.option_groups (name, input_type, is_required, sort_order)
    values ('Add-ons', 'multi', false, 7)
    returning id into v_group;
    insert into public.options (group_id, name, sort_order)
    values
      (v_group, 'Chocolate box', 1),
      (v_group, 'Balloon', 2),
      (v_group, 'Stuffed toy', 3),
      (v_group, 'Greeting card', 4),
      (v_group, 'Cake', 5);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Email template: quote sent (FR-EML-05)
-- ---------------------------------------------------------------------------

insert into public.email_templates (key, name, subject, body) values
  (
    'quote_sent',
    'Custom quote ready',
    'Your Shoppinher quote for order {{order_no}} is ready ({{quote_version}})',
    E'Hi {{display_name}},\n\nWe prepared your custom quote for order {{order_no}} ({{quote_version}}).\n\n{{quote_message}}\n\nItems total: PHP {{quote_items_total}}\nDelivery fee: PHP {{quote_delivery_fee}}\nTotal: PHP {{quote_total}}\n\nThis quote is valid until {{quote_expires_at}}.\n\nOpen your tracking page to accept the quote, request changes, or decline:\nTracking code: {{tracking_code}}\n{{tracking_url}}\n\nShoppinher'
  )
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 5. place_custom_request: atomic public custom request (no price shown)
-- ---------------------------------------------------------------------------

create or replace function public.place_custom_request(p_payload jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_branch public.branches%rowtype;
  v_slot public.time_slots%rowtype;
  v_start_type text := coalesce(nullif(btrim(coalesce(p_payload->>'start_type', '')), ''), 'build');
  v_fulfillment text := nullif(btrim(coalesce(p_payload->>'fulfillment_type', '')), '');
  v_date date;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_buyer_name text := nullif(btrim(coalesce(p_payload->>'buyer_name', '')), '');
  v_buyer_email text := lower(nullif(btrim(coalesce(p_payload->>'buyer_email', '')), ''));
  v_buyer_mobile text := public.normalize_ph_mobile(p_payload->>'buyer_mobile');
  v_recipient_name text := nullif(btrim(coalesce(p_payload->>'recipient_name', '')), '');
  v_recipient_mobile text := public.normalize_ph_mobile(p_payload->>'recipient_mobile');
  v_address_line text := nullif(btrim(coalesce(p_payload->>'address_line', '')), '');
  v_barangay text := nullif(btrim(coalesce(p_payload->>'barangay', '')), '');
  v_municipality text := nullif(btrim(coalesce(p_payload->>'municipality', '')), '');
  v_landmark text := nullif(btrim(coalesce(p_payload->>'landmark', '')), '');
  v_lat numeric;
  v_lng numeric;
  v_card_message text := nullif(btrim(coalesce(p_payload->>'card_message', '')), '');
  v_special_instructions text := nullif(btrim(coalesce(p_payload->>'special_instructions', '')), '');
  v_notes text := nullif(btrim(coalesce(p_payload->>'request_notes', '')), '');
  v_email_verified boolean := coalesce((p_payload->>'email_verified')::boolean, false);
  v_customer_id uuid;
  v_order public.orders%rowtype;
  v_order_no text;
  v_token text;
  v_today_check date;
  v_pickup_enabled boolean;
  v_delivery_enabled boolean;
  v_max_orders integer;
  v_booked integer;
  v_product record;
  v_variant record;
  v_category_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_size_tier_raw text := nullif(btrim(coalesce(p_payload->>'size_tier', '')), '');
  v_size_tier text;
  v_qty numeric(12,3);
  v_item_id uuid;
  v_material_cost numeric(12,2) := 0;
  v_max_lead integer := 0;
  v_earliest_date date;
  v_option jsonb;
  v_option_id uuid;
  v_option_name text;
  v_group_id uuid;
  v_group_name text;
  v_group_type text;
  v_group_required boolean;
  v_group_applies uuid;
  v_seen uuid[] := '{}';
  v_group_counts jsonb := '{}'::jsonb;
  v_count integer;
  v_selected_count integer := 0;
  v_group record;
  v_ref jsonb;
  v_ref_path text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid custom request';
  end if;
  if v_start_type not in ('product', 'build') then
    raise exception 'Choose a product to customize or Build your own';
  end if;
  if v_fulfillment not in ('pickup', 'delivery') then
    raise exception 'Choose pickup or delivery';
  end if;

  select coalesce((value #>> '{}')::boolean, true) into v_pickup_enabled
    from public.settings where key = 'storefront_pickup_enabled';
  select coalesce((value #>> '{}')::boolean, true) into v_delivery_enabled
    from public.settings where key = 'storefront_delivery_enabled';
  if v_fulfillment = 'pickup' and coalesce(v_pickup_enabled, true) is false then
    raise exception 'Online pickup ordering is currently unavailable';
  end if;
  if v_fulfillment = 'delivery' and coalesce(v_delivery_enabled, true) is false then
    raise exception 'Online delivery ordering is currently unavailable';
  end if;

  if v_buyer_name is null then
    raise exception 'Buyer name is required';
  end if;
  if v_buyer_email is null or v_buyer_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Enter a valid email address';
  end if;
  if v_buyer_mobile is null then
    raise exception 'Enter a valid PH mobile number';
  end if;
  if v_notes is not null and length(v_notes) > 1000 then
    raise exception 'Keep your notes under 1000 characters';
  end if;

  begin
    v_date := (p_payload->>'fulfillment_date')::date;
  exception when others then
    raise exception 'Choose a valid fulfillment date';
  end;
  if v_date is null or v_date < v_today then
    raise exception 'Choose a fulfillment date that is not in the past';
  end if;

  begin
    select * into v_branch from public.branches
     where id = (p_payload->>'branch_id')::uuid and is_active;
  exception when others then
    raise exception 'Choose a branch';
  end;
  if not found then
    raise exception 'Choose an active branch';
  end if;
  if v_branch.active_from is not null and v_date < v_branch.active_from then
    raise exception 'The selected branch is not active on that date';
  end if;
  if v_branch.active_to is not null and v_date > v_branch.active_to then
    raise exception 'The selected branch is not active on that date';
  end if;
  if v_fulfillment = 'pickup' and not v_branch.accepts_online_pickup then
    raise exception 'This branch does not accept online pickup orders';
  end if;

  begin
    select * into v_slot from public.time_slots
     where id = (p_payload->>'slot_id')::uuid and is_active;
  exception when others then
    raise exception 'Choose a time slot';
  end;
  if not found then
    raise exception 'Choose an active time slot';
  end if;

  -- Capacity enforcement (strict on the storefront).
  select max_orders into v_max_orders
    from public.capacity_rules
   where branch_id = v_branch.id and date = v_date and slot_id = v_slot.id;
  if v_max_orders is not null then
    select count(*) into v_booked
      from public.orders
     where branch_id = v_branch.id
       and fulfillment_date = v_date
       and slot_id = v_slot.id
       and status not in ('cancelled', 'expired');
    if v_booked >= v_max_orders then
      raise exception 'That time slot is fully booked. Please choose another date or slot.';
    end if;
  end if;

  if v_fulfillment = 'delivery' then
    if v_recipient_name is null then
      raise exception 'Recipient name is required for delivery';
    end if;
    if v_recipient_mobile is null then
      raise exception 'Enter a valid recipient mobile number';
    end if;
    if v_address_line is null then
      raise exception 'Street address is required for delivery';
    end if;
    if v_barangay is null then
      raise exception 'Barangay is required for delivery';
    end if;
    if v_municipality is null then
      raise exception 'Municipality/city is required for delivery';
    end if;
    if p_payload ? 'lat' and nullif(btrim(coalesce(p_payload->>'lat', '')), '') is not null then
      begin
        v_lat := round((p_payload->>'lat')::numeric, 6);
        v_lng := round((p_payload->>'lng')::numeric, 6);
      exception when others then
        raise exception 'Enter a valid map pin';
      end;
      if v_lat is null or v_lng is null or v_lat < -90 or v_lat > 90 or v_lng < -180 or v_lng > 180 then
        raise exception 'Enter a valid map pin';
      end if;
    end if;
  end if;

  -- Resolve starting design (pre-made product) or Build your own size tier.
  if v_start_type = 'product' then
    begin
      v_product_id := (p_payload->>'product_id')::uuid;
    exception when others then
      raise exception 'Choose a product to customize';
    end;
    select p.id, p.name, p.category_id, p.lead_time_hours, p.available_from, p.available_to,
           c.id as cat_id
      into v_product
      from public.products p
      join public.categories c on c.id = p.category_id
     where p.id = v_product_id
       and p.status = 'active' and p.is_visible_online and p.is_addon = false
       and p.is_customizable = true
       and c.is_visible_online and c.archived_at is null;
    if not found then
      raise exception 'That product is not available for customization';
    end if;
    v_category_id := v_product.category_id;

    if nullif(btrim(coalesce(p_payload->>'variant_id', '')), '') is not null then
      begin
        v_variant_id := (p_payload->>'variant_id')::uuid;
      exception when others then
        raise exception 'Choose a valid size/variant';
      end;
      select v.id, v.name, v.sku, v.price, v.misc_cost, v.manual_unit_cost
        into v_variant
        from public.product_variants v
       where v.id = v_variant_id and v.product_id = v_product_id and v.is_active;
      if not found then
        raise exception 'Choose a valid size/variant';
      end if;
    else
      select v.id, v.name, v.sku, v.price, v.misc_cost, v.manual_unit_cost
        into v_variant
        from public.product_variants v
       where v.product_id = v_product_id and v.is_active
       order by v.sort_order, v.variant_no
       limit 1;
      if not found then
        raise exception 'That product has no available sizes right now';
      end if;
    end if;

    if (v_product.available_from is not null and v_date < v_product.available_from)
       or (v_product.available_to is not null and v_date > v_product.available_to) then
      raise exception 'That product is not available on the selected date';
    end if;
    v_max_lead := coalesce(v_product.lead_time_hours, 0);
  else
    v_size_tier := case lower(coalesce(v_size_tier_raw, ''))
      when 'small' then 'Small'
      when 'medium' then 'Medium'
      when 'large' then 'Large'
      when 'extra large' then 'Extra Large'
      when 'xl' then 'Extra Large'
      else null
    end;
    if v_size_tier is null then
      raise exception 'Choose a valid size tier';
    end if;
  end if;

  v_qty := coalesce((p_payload->>'qty')::numeric, 1);
  if v_qty <= 0 or v_qty > 20 or v_qty <> trunc(v_qty) then
    raise exception 'Enter a valid whole-number quantity';
  end if;

  -- Validate option selections against active option groups applicable to this
  -- product category (or all-null groups for Build your own).
  if p_payload ? 'option_ids' and p_payload->'option_ids' <> 'null'::jsonb then
    if jsonb_typeof(p_payload->'option_ids') <> 'array' then
      raise exception 'Choose valid options';
    end if;
    for v_option in select value from jsonb_array_elements(p_payload->'option_ids') loop
      begin
        v_option_id := (v_option #>> '{}')::uuid;
      exception when others then
        raise exception 'Choose valid options';
      end;
      if v_option_id = any(v_seen) then
        raise exception 'You selected the same option twice';
      end if;
      v_seen := array_append(v_seen, v_option_id);
      select o.name, og.id, og.name, og.input_type, og.is_required, og.applies_to_category_id
        into v_option_name, v_group_id, v_group_name, v_group_type, v_group_required, v_group_applies
        from public.options o
        join public.option_groups og on og.id = o.group_id
       where o.id = v_option_id and o.is_active and og.is_active;
      if not found then
        raise exception 'One of the selected options is no longer available';
      end if;
      if v_group_applies is not null and (v_category_id is null or v_group_applies <> v_category_id) then
        raise exception 'One of the selected options is not available for this product';
      end if;
      v_count := coalesce((v_group_counts->>v_group_id::text)::int, 0) + 1;
      v_group_counts := jsonb_set(v_group_counts, array[v_group_id::text], to_jsonb(v_count), true);
      if v_group_type = 'single' and v_count > 1 then
        raise exception 'Choose only one option for %', v_group_name;
      end if;
      v_selected_count := v_selected_count + 1;
    end loop;
  end if;

  for v_group in
    select og.id, og.name, og.is_required
      from public.option_groups og
     where og.is_active
       and (og.applies_to_category_id is null
            or (v_category_id is not null and og.applies_to_category_id = v_category_id))
       and exists (select 1 from public.options o where o.group_id = og.id and o.is_active)
     order by og.sort_order, og.name
  loop
    if v_group.is_required and coalesce((v_group_counts->>v_group.id::text)::int, 0) = 0 then
      raise exception 'Choose an option for %', v_group.name;
    end if;
  end loop;

  -- Reference photos (paths already uploaded to FILES_DIR/custom-references).
  if p_payload ? 'reference_paths' and p_payload->'reference_paths' <> 'null'::jsonb then
    if jsonb_typeof(p_payload->'reference_paths') <> 'array' then
      raise exception 'Invalid reference photos';
    end if;
    if jsonb_array_length(p_payload->'reference_paths') > 4 then
      raise exception 'Upload up to 4 reference photos';
    end if;
    for v_ref in select value from jsonb_array_elements(p_payload->'reference_paths') loop
      v_ref_path := btrim(coalesce(v_ref #>> '{}', ''));
      if v_ref_path !~ '^custom-references/[a-z0-9-]+\.(jpg|png|webp)$' then
        raise exception 'Invalid reference photo path';
      end if;
    end loop;
  end if;

  -- Earliest fulfillment date includes product lead time (same as online orders).
  v_earliest_date := ((now() at time zone 'Asia/Manila')
    + make_interval(hours => v_max_lead))::date;
  if v_date < v_earliest_date then
    raise exception 'Choose a fulfillment date on or after %',
      to_char(v_earliest_date, 'FMMonth FMDD, YYYY');
  end if;

  -- Match or create the customer (mobile first, then email).
  select id into v_customer_id from public.customers where mobile = v_buyer_mobile;
  if v_customer_id is null then
    select id into v_customer_id from public.customers
     where lower(email) = v_buyer_email order by created_at limit 1;
  end if;
  if v_customer_id is null then
    insert into public.customers (
      full_name, mobile, email, email_verified_at, privacy_consent_at
    ) values (
      v_buyer_name, v_buyer_mobile, v_buyer_email,
      case when v_email_verified then now() else null end,
      now()
    ) returning id into v_customer_id;
  else
    update public.customers set
      full_name = coalesce(nullif(full_name, ''), v_buyer_name),
      mobile = coalesce(mobile, v_buyer_mobile),
      email = coalesce(v_buyer_email, email),
      email_verified_at = case when v_email_verified then now() else email_verified_at end,
      privacy_consent_at = coalesce(privacy_consent_at, now())
    where id = v_customer_id;
  end if;

  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  loop
    v_token := public.generate_tracking_token();
    exit when not exists (select 1 from public.orders where tracking_token = v_token);
  end loop;

  insert into public.orders (
    order_no, branch_id, source, customer_id, status, payment_status,
    fulfillment_type, fulfillment_date, slot_id, recipient_name, recipient_mobile,
    card_message, special_instructions, discount_total, delivery_fee,
    delivery_fee_status, other_charges, min_payment_required, tracking_token,
    expires_at, created_by
  ) values (
    v_order_no, v_branch.id, 'website', v_customer_id, 'quote_pending', 'unpaid',
    v_fulfillment, v_date, v_slot.id, v_recipient_name, v_recipient_mobile,
    v_card_message, v_special_instructions, 0, 0,
    case when v_fulfillment = 'delivery' then 'pending' else 'not_applicable' end,
    0, 0, v_token, null, null
  ) returning * into v_order;

  -- Unpriced draft line: staff adjust recipe/items and price before sending.
  if v_start_type = 'product' then
    select coalesce(sum(ri.quantity * m.unit_cost), 0) + coalesce(v_variant.misc_cost, 0)
      into v_material_cost
      from public.recipe_items ri
      join public.materials m on m.id = ri.material_id
     where ri.variant_id = v_variant.id;
    insert into public.order_items (
      order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
      qty, catalog_price, unit_price, line_total, unit_cost_snap,
      fulfillment_mode, is_custom, customization_notes, created_by
    ) values (
      v_order.id, v_variant.id, v_product.name, v_variant.name, v_variant.sku,
      v_qty, v_variant.price, 0, 0, round(v_material_cost, 2),
      'made_to_order', true, v_notes, null
    ) returning id into v_item_id;

    insert into public.order_item_materials (order_item_id, material_id, qty)
    select v_item_id, ri.material_id, ri.quantity * v_qty
      from public.recipe_items ri
     where ri.variant_id = v_variant.id
    on conflict (order_item_id, material_id) do nothing;
  else
    insert into public.order_items (
      order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
      qty, catalog_price, unit_price, line_total, unit_cost_snap,
      fulfillment_mode, is_custom, customization_notes, created_by
    ) values (
      v_order.id, null, 'Custom arrangement', 'Build your own — ' || v_size_tier, 'CUSTOM',
      v_qty, 0, 0, 0, 0,
      'made_to_order', true, v_notes, null
    ) returning id into v_item_id;
  end if;

  -- Snapshot selected options.
  for v_option in select value from jsonb_array_elements(
    case when jsonb_typeof(p_payload->'option_ids') = 'array' then p_payload->'option_ids' else '[]'::jsonb end
  ) loop
    v_option_id := (v_option #>> '{}')::uuid;
    select o.name into v_option_name from public.options o where o.id = v_option_id;
    insert into public.order_item_options (order_item_id, option_id, option_name_snap)
    values (v_item_id, v_option_id, v_option_name);
  end loop;

  -- Attach reference photos uploaded by the customer.
  for v_ref in select value from jsonb_array_elements(
    case when jsonb_typeof(p_payload->'reference_paths') = 'array' then p_payload->'reference_paths' else '[]'::jsonb end
  ) loop
    v_ref_path := btrim(v_ref #>> '{}');
    insert into public.attachments (owner_type, owner_id, path, kind)
    values ('order', v_order.id, v_ref_path, 'reference');
  end loop;

  if v_fulfillment = 'delivery' then
    insert into public.deliveries (
      order_id, status, address_line, barangay, municipality, landmark,
      lat, lng, rider_fee, created_by
    ) values (
      v_order.id, 'pending', v_address_line, v_barangay, v_municipality, v_landmark,
      v_lat, v_lng, 0, null
    );
  end if;

  perform public.recalc_order_totals(v_order.id);
  select * into v_order from public.orders where id = v_order.id for update;

  insert into public.order_events (order_id, type, to_value, note, actor_kind)
  values (
    v_order.id, 'created', 'quote_pending',
    'Custom quote requested · ' || v_fulfillment || ' · ' ||
      case when v_start_type = 'product'
        then v_product.name || ' — ' || v_variant.name
        else 'Build your own — ' || v_size_tier
      end || ' · ' || v_selected_count || ' option(s)',
    'customer'
  );

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Quote email payload helper
-- ---------------------------------------------------------------------------

create or replace function public.quote_email_extra(p_quote_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'quote_version', 'v' || q.version::text,
    'quote_message', coalesce(q.message, ''),
    'quote_items_total', to_char(q.items_total, 'FM999999990.00'),
    'quote_delivery_fee', to_char(q.delivery_fee, 'FM999999990.00'),
    'quote_total', to_char(q.total, 'FM999999990.00'),
    'quote_expires_at', to_char(q.expires_at at time zone 'Asia/Manila', 'FMMon FMDD, YYYY FMHH12:MI AM')
  )
  from public.quotes q
  where q.id = p_quote_id;
$$;

-- ---------------------------------------------------------------------------
-- 7. Staff send quote (final pricing, delivery fee, expiry, email)
-- ---------------------------------------------------------------------------

create or replace function public.send_quote(
  p_order_id uuid,
  p_actor uuid,
  p_message text,
  p_expiry_hours integer default null,
  p_delivery_fee numeric default null
) returns public.quotes
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_quote public.quotes%rowtype;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  v_hours integer;
  v_setting_hours numeric;
  v_version integer;
  v_items_total numeric(12,2);
  v_delivery_fee numeric(12,2);
  v_snapshot jsonb;
  v_active_count integer;
  v_unpriced_count integer;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.staff_has_branch_role(p_actor, v_order.branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier can send a quote';
  end if;
  if v_order.status <> 'quote_pending' then
    raise exception 'Quotes can only be sent while the order is quote pending';
  end if;

  select count(*),
         count(*) filter (where oi.unit_price <= 0 or oi.qty <= 0 or oi.unit_price is null)
    into v_active_count, v_unpriced_count
    from public.order_items oi
   where oi.order_id = p_order_id and oi.voided_at is null;
  if v_active_count = 0 then
    raise exception 'Add at least one priced item before sending the quote';
  end if;
  if v_unpriced_count > 0 then
    raise exception 'Set a price greater than 0 for every item before sending the quote';
  end if;

  if v_order.fulfillment_type = 'delivery' then
    if p_delivery_fee is null then
      raise exception 'Enter the customer delivery fee before sending the quote';
    end if;
    if p_delivery_fee < 0 then
      raise exception 'Delivery fee cannot be negative';
    end if;
    v_delivery_fee := round(p_delivery_fee, 2);
    update public.orders set
      delivery_fee = v_delivery_fee,
      delivery_fee_status = 'set'
    where id = p_order_id;
  else
    v_delivery_fee := 0;
    update public.orders set
      delivery_fee = 0,
      delivery_fee_status = 'not_applicable'
    where id = p_order_id;
  end if;

  -- Normalize line totals then recalculate order totals.
  update public.order_items set
    line_total = round(qty * unit_price, 2)
  where order_id = p_order_id and voided_at is null;

  select * into v_order from public.recalc_order_totals(p_order_id) for update;
  if v_order.subtotal <= 0 then
    raise exception 'Quote items total must be greater than 0';
  end if;

  select coalesce((value #>> '{}')::numeric, 24) into v_setting_hours
    from public.settings where key = 'quote_expiry_hours';
  v_hours := coalesce(p_expiry_hours, v_setting_hours::integer, 24);
  if v_hours < 1 or v_hours > 720 then
    raise exception 'Quote expiry must be between 1 and 720 hours';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'item_id', oi.id,
      'variant_id', oi.variant_id,
      'product_name', oi.product_name_snap,
      'variant_name', oi.variant_name_snap,
      'sku', oi.sku_snap,
      'qty', oi.qty,
      'unit_price', oi.unit_price,
      'line_total', oi.line_total,
      'customization_notes', oi.customization_notes,
      'options', coalesce((
        select jsonb_agg(jsonb_build_object('option_id', oio.option_id, 'name', oio.option_name_snap)
                         order by oio.created_at, oio.id)
          from public.order_item_options oio
         where oio.order_item_id = oi.id
      ), '[]'::jsonb)
    ) order by oi.created_at, oi.id
  ) into v_snapshot
  from public.order_items oi
  where oi.order_id = p_order_id and oi.voided_at is null;

  -- Supersede any older open/sent quote rows before creating the new version.
  update public.quotes set status = 'superseded'
   where order_id = p_order_id and status in ('draft', 'sent');

  select coalesce(max(version), 0) + 1 into v_version
    from public.quotes where order_id = p_order_id;

  insert into public.quotes (
    order_id, version, items_total, delivery_fee, total, message, status,
    items_snapshot, sent_at, expires_at, created_by
  ) values (
    p_order_id, v_version, v_order.subtotal, v_delivery_fee, v_order.total,
    v_message, 'sent', coalesce(v_snapshot, '[]'::jsonb), now(),
    now() + make_interval(hours => v_hours), p_actor
  ) returning * into v_quote;

  update public.orders set
    status = 'quoted',
    expires_at = v_quote.expires_at,
    accepted_quote_id = null
  where id = p_order_id;

  insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind, actor_user_id)
  values (
    p_order_id, 'status_changed', 'quote_pending', 'quoted',
    'Quote v' || v_version || ' sent · total ₱' || to_char(v_quote.total, 'FM999999990.00') ||
      ' · valid ' || v_hours || 'h',
    'staff', p_actor
  );

  perform public.enqueue_order_customer_email(
    p_order_id,
    'quote_sent',
    public.quote_email_extra(v_quote.id)
  );

  return v_quote;
end;
$$;

create or replace function public.resend_quote(
  p_order_id uuid,
  p_actor uuid
) returns public.quotes
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_quote public.quotes%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.staff_has_branch_role(p_actor, v_order.branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier can resend a quote';
  end if;
  if v_order.status <> 'quoted' then
    raise exception 'Only a sent quote can be resent';
  end if;
  select * into v_quote from public.quotes
   where order_id = p_order_id and status = 'sent'
   order by version desc limit 1 for update;
  if not found then raise exception 'No open sent quote found'; end if;
  if v_quote.expires_at is not null and v_quote.expires_at <= now() then
    raise exception 'This quote has expired';
  end if;
  perform public.enqueue_order_customer_email(
    p_order_id,
    'quote_sent',
    public.quote_email_extra(v_quote.id)
  );
  insert into public.order_events (order_id, type, note, actor_kind, actor_user_id)
  values (p_order_id, 'quote_resent', 'Quote v' || v_quote.version || ' email queued again', 'staff', p_actor);
  return v_quote;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Customer quote response (tracker token validated by server action)
-- ---------------------------------------------------------------------------

create or replace function public.respond_quote(
  p_order_id uuid,
  p_action text,
  p_note text default null
) returns public.quotes
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_quote public.quotes%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_hours numeric := 24;
  v_peak boolean := false;
  v_min numeric(12,2);
begin
  if p_action not in ('accept', 'request_changes', 'decline') then
    raise exception 'Choose a valid quote response';
  end if;
  if length(coalesce(v_note, '')) > 1000 then
    raise exception 'Keep your note under 1000 characters';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status <> 'quoted' then
    raise exception 'This quote is no longer open for response';
  end if;

  select * into v_quote from public.quotes
   where order_id = p_order_id
   order by version desc limit 1 for update;
  if not found or v_quote.status <> 'sent' then
    raise exception 'No open quote was found for this order';
  end if;

  if v_quote.expires_at is not null and v_quote.expires_at <= now() then
    update public.quotes set status = 'expired', responded_at = now() where id = v_quote.id;
    update public.orders set
      status = 'cancelled',
      cancelled_at = coalesce(cancelled_at, now()),
      cancel_reason = 'Quote expired',
      expires_at = null
    where id = p_order_id;
    insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind)
    values (p_order_id, 'status_changed', 'quoted', 'cancelled',
            'Quote v' || v_quote.version || ' expired automatically', 'system');
    return (select * from public.quotes where id = v_quote.id);
  end if;

  if p_action = 'accept' then
    update public.quotes set
      status = 'accepted',
      responded_at = now(),
      response_note = v_note
    where id = v_quote.id
    returning * into v_quote;

    -- Accepted version locks the quoted lines and recipe lines.
    update public.order_items set
      locked_by_quote_id = v_quote.id
    where order_id = p_order_id and voided_at is null;

    select coalesce((value #>> '{}')::boolean, false) into v_peak
      from public.settings where key = 'peak_mode';
    select coalesce((value #>> '{}')::numeric, 24) into v_hours
      from public.settings
     where key = case when coalesce(v_peak, false)
       then 'unpaid_expiry_hours_peak' else 'unpaid_expiry_hours' end;
    if v_hours is null or v_hours < 1 then v_hours := 24; end if;

    update public.orders set
      status = 'awaiting_payment',
      accepted_quote_id = v_quote.id,
      expires_at = now() + make_interval(hours => v_hours::integer)
    where id = p_order_id;
    select * into v_order from public.recalc_order_totals(p_order_id) for update;
    v_min := v_order.min_payment_required;

    insert into public.order_events (order_id, type, note, actor_kind)
    values (p_order_id, 'quote_accepted',
            'Quote v' || v_quote.version || ' accepted · total ₱' ||
            to_char(v_quote.total, 'FM999999990.00') || ' · lines locked', 'customer');
    insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind)
    values (p_order_id, 'status_changed', 'quoted', 'awaiting_payment',
            'Quote v' || v_quote.version || ' accepted · minimum payment ₱' ||
            to_char(v_min, 'FM999999990.00'), 'customer');
    return v_quote;
  elsif p_action = 'request_changes' then
    if v_note is null then
      raise exception 'Tell us what you would like changed';
    end if;
    update public.quotes set
      status = 'changes_requested',
      responded_at = now(),
      response_note = v_note
    where id = v_quote.id
    returning * into v_quote;
    update public.orders set
      status = 'quote_pending',
      expires_at = null
    where id = p_order_id;
    insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind)
    values (p_order_id, 'status_changed', 'quoted', 'quote_pending',
            'Customer requested changes to quote v' || v_quote.version || ': ' || v_note,
            'customer');
    return v_quote;
  else
    update public.quotes set
      status = 'declined',
      responded_at = now(),
      response_note = v_note
    where id = v_quote.id
    returning * into v_quote;
    update public.orders set
      status = 'cancelled',
      cancelled_at = coalesce(cancelled_at, now()),
      cancel_reason = 'Customer declined the quote',
      expires_at = null
    where id = p_order_id;
    insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind)
    values (p_order_id, 'status_changed', 'quoted', 'cancelled',
            'Customer declined quote v' || v_quote.version ||
            coalesce(' · ' || v_note, ''), 'customer');
    return v_quote;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. expire_quotes: every 15 min cron (DESIGN §12.4)
-- ---------------------------------------------------------------------------

create or replace function public.expire_quotes()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select o.id as order_id, o.status as order_status, q.id as quote_id, q.version
      from public.orders o
      join public.quotes q on q.id = (
        select q2.id from public.quotes q2
         where q2.order_id = o.id
         order by q2.version desc limit 1
      )
     where o.status = 'quoted'
       and q.status = 'sent'
       and q.expires_at is not null
       and q.expires_at <= now()
     order by o.created_at
       for update of o, q skip locked
  loop
    update public.quotes set status = 'expired', responded_at = now()
     where id = r.quote_id;
    update public.orders set
      status = 'cancelled',
      cancelled_at = coalesce(cancelled_at, now()),
      cancel_reason = 'Quote expired',
      expires_at = null
    where id = r.order_id;
    insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind)
    values (r.order_id, 'status_changed', 'quoted', 'cancelled',
            'Quote v' || r.version || ' expired automatically', 'system');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Remove direct staff status shortcuts for quote transitions
-- ---------------------------------------------------------------------------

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
    select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
      into v_verified
      from public.payments where order_id = p_order_id and status = 'verified';
    if v_verified < v_order.min_payment_required then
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

-- Allow item removal/edits during quote_pending drafts (pricing/recipe edits
-- happen in the quote editor before the quote is sent).
create or replace function public.remove_order_item(
  p_order_id uuid,
  p_item_id uuid,
  p_reason text,
  p_actor uuid
) returns public.order_items
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
  v_unit public.product_units%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.staff_has_branch_role(p_actor, v_order.branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier can edit order items';
  end if;
  if v_order.status not in ('confirmed', 'in_production', 'quote_pending') then
    raise exception 'Items can only be removed while the order is quote pending, confirmed or in production';
  end if;

  select * into v_item
    from public.order_items
   where id = p_item_id and order_id = p_order_id and voided_at is null
   for update;
  if not found then raise exception 'Order item not found'; end if;
  if v_item.item_status = 'ready' and v_item.fulfillment_mode <> 'from_unit' then
    raise exception 'Undo Ready before removing this item';
  end if;

  if v_item.fulfillment_mode = 'from_unit' and v_item.product_unit_id is not null then
    select * into v_unit from public.product_units where id = v_item.product_unit_id for update;
    if found and v_unit.sold_order_item_id = v_item.id then
      update public.product_units
         set status = 'in_stock', sold_order_item_id = null
       where id = v_unit.id;
      insert into public.finished_movements (
        branch_id, variant_id, product_unit_id, type, qty, unit_cost,
        ref_type, ref_id, reason, created_by
      ) values (
        v_order.branch_id, v_unit.variant_id, v_unit.id, 'returned', 1, v_unit.unit_cost,
        'order_item', v_item.id, 'Unit fulfillment removed with order item', p_actor
      );
    end if;
  end if;

  update public.order_items set
    voided_at = now(),
    voided_by = p_actor,
    void_reason = v_reason
  where id = v_item.id
  returning * into v_item;

  insert into public.order_events (order_id, type, note, actor_kind, actor_user_id)
  values (
    p_order_id, 'item_removed',
    v_item.product_name_snap || ' — ' || v_item.variant_name_snap || ' × ' ||
      to_char(v_item.qty, 'FM999999990.###') || coalesce(' · ' || v_reason, ''),
    'staff', p_actor
  );

  perform public.recalc_order_totals(p_order_id);
  update public.orders set refund_due = amount_paid > total where id = p_order_id;
  return v_item;
end;
$$;
