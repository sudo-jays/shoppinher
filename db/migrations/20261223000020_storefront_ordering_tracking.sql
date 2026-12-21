-- Phase 2 (D-69): storefront ordering, short tracking tokens, customer tracking
-- lookups, email outbox + OTP, rate limiting, and expiry jobs.
--
-- Root-cause notes:
--   * tracking tokens become 12-char Crockford Base32 (~60 bits) issued by a
--     shared SQL/TS helper; existing order tokens are regenerated here;
--   * place_online_order is the single atomic write path for website orders
--     and recomputes all prices/totals/minimums from catalog data;
--   * verified/rejected payments drive website order confirmation and email
--     outbox entries through one trigger, so every payment path behaves alike;
--   * order status emails are queued by a single orders status trigger.

-- ---------------------------------------------------------------------------
-- Catalog / settings additions
-- ---------------------------------------------------------------------------

alter table public.products
  add column if not exists is_featured_online boolean not null default false;

create index if not exists products_featured_online_idx
  on public.products (is_featured_online)
  where is_featured_online = true;

insert into public.settings (key, value) values
  ('storefront_pickup_enabled', 'true'::jsonb),
  ('storefront_delivery_enabled', 'true'::jsonb),
  ('storefront_announcement_active', 'true'::jsonb),
  ('storefront_announcement', '"Fresh flowers, hand-tied with care — order online for pickup or delivery."'::jsonb),
  ('storefront_hero_eyebrow', '"Roxas City, Capiz"'::jsonb),
  ('storefront_hero_title', '"Floral crafts & personalized gifts, made with care."'::jsonb),
  ('storefront_hero_subtitle', '"Handcrafted bouquets, dried arrangements, balloons and gifts — browse our collection and order online for pickup or delivery."'::jsonb),
  ('storefront_hero_cta', '"Shop the collection"'::jsonb),
  ('storefront_about_title', '"Made in Roxas City, for the people you love"'::jsonb),
  ('storefront_about_body', '"Shoppinher creates handcrafted floral arrangements, dried florals, balloon setups and personalized gifts. Every order is prepared by our team with fresh materials and careful wrapping."'::jsonb),
  ('storefront_contact_note', '"Have a question or a custom request? Message us on Facebook or visit the shop."'::jsonb),
  ('storefront_faqs', '[{"question":"How do I place an order?","answer":"Choose your items, add them to your cart, and check out with pickup or delivery details. We will guide you to the payment page after you place the order."},{"question":"How do I pay?","answer":"Pay online via GCash, Maribank or BDO and upload your reference screenshot, or choose Cash on Pickup / Cash on Delivery on your order tracking page."},{"question":"Is the delivery fee included?","answer":"Delivery fees are confirmed by our staff after you place a delivery order. You will see the updated fee and balance on your tracking page."},{"question":"Can I cancel or change my order?","answer":"Please message us as soon as possible. Once an order is in production, changes depend on what has already been prepared."}]'::jsonb),
  ('policy_delivery', '"Delivery orders are confirmed after the minimum payment is verified. Delivery fees are set by staff based on location and are shown on your order tracking page. Our rider will contact the recipient before delivery. Please make sure the contact number and address are complete and accurate."'::jsonb),
  ('policy_refund', '"If we cannot fulfill your order, we will contact you to arrange a replacement or refund. Verified payments are refunded through the same payment method where possible. Custom and perishable flower orders are reviewed case by case once production has started."'::jsonb),
  ('policy_substitution', '"Flowers and gift items are subject to availability. If a stem, color or container is unavailable, we may substitute it with an item of equal or greater value while keeping the overall design and color palette as close as possible."'::jsonb),
  ('policy_privacy', '"We only collect the details needed to prepare, deliver and track your order: your name, mobile number, email address, delivery address, order items and payment references. We do not sell or share your personal information. Payment screenshots are visible only to authorized staff."'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Tracking token helpers (Crockford Base32, 12 chars = 60 bits)
-- ---------------------------------------------------------------------------

create or replace function public.generate_tracking_token()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_result text := '';
  v_value integer;
  i integer;
  j integer;
begin
  -- 12 × 5 bits = first 60 bits of the 64 available random bits.
  for i in 0..11 loop
    v_value := 0;
    for j in 0..4 loop
      v_value := v_value * 2 + get_bit(v_bytes, i * 5 + j);
    end loop;
    v_result := v_result || substr(v_alphabet, v_value + 1, 1);
  end loop;
  return v_result;
end;
$$;

create or replace function public.is_tracking_token(p_value text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(p_value, '') ~ '^[0-9A-HJKMNP-TV-Z]{12}$';
$$;

-- Regenerate every pre-Phase-2 token (long random strings) into a short token.
do $$
declare
  v_row record;
  v_token text;
begin
  for v_row in select id from public.orders where not public.is_tracking_token(tracking_token) loop
    loop
      v_token := public.generate_tracking_token();
      exit when not exists (select 1 from public.orders where tracking_token = v_token);
    end loop;
    update public.orders set tracking_token = v_token where id = v_row.id;
  end loop;
end;
$$;

alter table public.orders drop constraint if exists orders_tracking_token_format_check;
alter table public.orders
  add constraint orders_tracking_token_format_check
  check (tracking_token ~ '^[0-9A-HJKMNP-TV-Z]{12}$');

-- ---------------------------------------------------------------------------
-- Small shared helpers
-- ---------------------------------------------------------------------------

create or replace function public.normalize_ph_mobile(p_raw text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  with d as (
    select regexp_replace(coalesce(p_raw, ''), '\D', '', 'g') as digits
  )
  select case
    when length(digits) = 12 and left(digits, 2) = '63' then '+' || digits
    when length(digits) = 11 and left(digits, 1) = '0' then '+63' || substr(digits, 2)
    when length(digits) = 10 and left(digits, 1) = '9' then '+63' || digits
    else null
  end
  from d;
$$;

create or replace function public.display_name(p_full_name text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  with parts as (
    select array_remove(regexp_split_to_array(btrim(coalesce(p_full_name, '')), '\s+'), '') as words
  )
  select case
    when cardinality(words) = 0 then 'Customer'
    when cardinality(words) = 1 then words[1]
    else words[1] || ' ' || upper(left(words[cardinality(words)], 1)) || '.'
  end
  from parts;
$$;

-- ---------------------------------------------------------------------------
-- Email templates, outbox, OTP verifications, rate limits
-- ---------------------------------------------------------------------------

create table if not exists public.email_templates (
  key text primary key check (btrim(key) <> ''),
  name text not null check (btrim(name) <> ''),
  subject text not null check (btrim(subject) <> ''),
  body text not null check (btrim(body) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_email text not null check (btrim(to_email) <> ''),
  template text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  sent_at timestamptz,
  order_id uuid references public.orders(id) on delete set null,
  smtp_account text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists email_outbox_queue_idx
  on public.email_outbox (status, created_at)
  where status = 'queued';
create index if not exists email_outbox_order_idx on public.email_outbox (order_id);

create table if not exists public.email_verifications (
  id uuid primary key default gen_random_uuid(),
  email text not null check (btrim(email) <> ''),
  code_hash text not null check (length(code_hash) = 64),
  purpose text not null check (purpose in ('checkout', 'find_orders')),
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  verified_at timestamptz,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists email_verifications_email_idx
  on public.email_verifications (lower(email), purpose, created_at desc);
create index if not exists email_verifications_expires_idx on public.email_verifications (expires_at);

create table if not exists public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  count integer not null default 1 check (count >= 1),
  updated_at timestamptz not null default now(),
  primary key (bucket, window_start)
);

create index if not exists rate_limits_window_idx on public.rate_limits (window_start);

create trigger trg_email_templates_updated_at
  before update on public.email_templates
  for each row execute function public.set_updated_at();
create trigger trg_email_templates_audit
  after insert or update or delete on public.email_templates
  for each row execute function public.audit_trigger('key');

-- NOTE: email_outbox/email_verifications intentionally have no audit trigger:
-- outbox payloads contain one-time OTP codes and verification rows contain
-- hashes, which must not be copied into audit_log.
create trigger trg_email_outbox_updated_at
  before update on public.email_outbox
  for each row execute function public.set_updated_at();

insert into public.email_templates (key, name, subject, body) values
  (
    'otp',
    'One-time verification code',
    'Your Shoppinher verification code: {{code}}',
    E'Hi,\n\nYour Shoppinher verification code is {{code}}. It expires in {{expires_minutes}} minutes.\n\nIf you did not request this code, you can ignore this email.\n\nShoppinher'
  ),
  (
    'order_received',
    'Order received',
    'We received your order {{order_no}}',
    E'Hi {{display_name}},\n\nThank you for your order {{order_no}}!\n\nAmount due now: PHP {{amount_due}}\nFulfillment: {{fulfillment_type}} on {{fulfillment_date}} ({{slot_label}})\nBranch: {{branch_name}}\n\nPay and track your order here:\n{{tracking_url}}\n\nThe delivery fee for delivery orders is confirmed by our staff after we review your order.\n\nShoppinher'
  ),
  (
    'payment_verified',
    'Payment verified',
    'Payment received for order {{order_no}}',
    E'Hi {{display_name}},\n\nWe verified your payment for order {{order_no}}. {{note}}\n\nTotal: PHP {{total}}\nPaid: PHP {{amount_paid}}\nBalance: PHP {{balance}}\nPickup shelf code: {{shelf_no}}\n\nTrack your order:\n{{tracking_url}}\n\nShoppinher'
  ),
  (
    'payment_rejected',
    'Payment needs attention',
    'Payment could not be verified for order {{order_no}}',
    E'Hi {{display_name}},\n\nWe could not verify the payment submitted for order {{order_no}}.\nReason: {{reason}}\n\nPlease check your payment reference and submit again from your tracking page:\n{{tracking_url}}\n\nShoppinher'
  ),
  (
    'balance_request',
    'Balance payment request',
    'Balance due for order {{order_no}}',
    E'Hi {{display_name}},\n\nYour order {{order_no}} has a remaining balance of PHP {{balance}}.\n\nPlease settle the balance here:\n{{tracking_url}}\n\nShoppinher'
  ),
  (
    'ready_for_pickup',
    'Order ready for pickup',
    'Your order {{order_no}} is ready for pickup',
    E'Hi {{display_name}},\n\nGood news — your order {{order_no}} is ready for pickup at {{branch_name}}.\nShelf code: {{shelf_no}}\nScheduled: {{fulfillment_date}} ({{slot_label}})\n\nShow this tracking link or your QR at the counter:\n{{tracking_url}}\n\nShoppinher'
  ),
  (
    'out_for_delivery',
    'Order out for delivery',
    'Your order {{order_no}} is out for delivery',
    E'Hi {{display_name}},\n\nYour order {{order_no}} is on its way. Please keep your phone nearby and prepare any remaining balance of PHP {{balance}} if paying cash on delivery.\n\nTrack your order:\n{{tracking_url}}\n\nShoppinher'
  ),
  (
    'order_cancelled',
    'Order cancelled',
    'Your order {{order_no}} was cancelled',
    E'Hi {{display_name}},\n\nYour order {{order_no}} has been cancelled.\nReason: {{reason}}\n\nIf you already paid, our team will contact you about any refund or next steps.\n\nShoppinher'
  ),
  (
    'order_expired',
    'Unpaid order expired',
    'Your order {{order_no}} has expired',
    E'Hi {{display_name}},\n\nYour unpaid order {{order_no}} was automatically expired because payment was not verified in time. You are welcome to place a new order anytime.\n\nShoppinher'
  )
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Enqueue helpers
-- ---------------------------------------------------------------------------

create or replace function public.enqueue_email(
  p_to_email text,
  p_template text,
  p_payload jsonb default '{}'::jsonb,
  p_order_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_to text := lower(btrim(coalesce(p_to_email, '')));
  v_peak boolean := false;
  v_minimal boolean := true;
  v_active boolean;
  v_id uuid;
begin
  if v_to = '' then
    return null;
  end if;
  if p_template in ('ready_for_pickup', 'out_for_delivery', 'order_cancelled', 'order_expired') then
    select coalesce((value #>> '{}')::boolean, false) into v_peak
      from public.settings where key = 'peak_mode';
    select coalesce((value #>> '{}')::boolean, true) into v_minimal
      from public.settings where key = 'peak_minimal_emails';
    if coalesce(v_peak, false) and coalesce(v_minimal, true) then
      return null;
    end if;
  end if;

  select is_active into v_active from public.email_templates where key = p_template;
  if v_active is false then
    return null;
  end if;

  insert into public.email_outbox (to_email, template, payload, status, order_id)
  values (v_to, p_template, coalesce(p_payload, '{}'::jsonb), 'queued', p_order_id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.order_email_payload(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_id', o.id,
    'order_no', o.order_no,
    'display_name', public.display_name(c.full_name),
    'customer_name', coalesce(c.full_name, ''),
    'tracking_token', o.tracking_token,
    'branch_name', b.name,
    'total', to_char(o.total, 'FM999999990.00'),
    'amount_paid', to_char(o.amount_paid, 'FM999999990.00'),
    'balance', to_char(greatest(o.balance, 0), 'FM999999990.00'),
    'amount_due', to_char(greatest(o.balance, 0), 'FM999999990.00'),
    'fulfillment_type', o.fulfillment_type,
    'fulfillment_date', to_char(o.fulfillment_date, 'YYYY-MM-DD'),
    'slot_label', coalesce(ts.label, ''),
    'shelf_no', coalesce(o.shelf_no, ''),
    'status', o.status
  )
  from public.orders o
  left join public.customers c on c.id = o.customer_id
  left join public.branches b on b.id = o.branch_id
  left join public.time_slots ts on ts.id = o.slot_id
  where o.id = p_order_id;
$$;

create or replace function public.enqueue_order_customer_email(
  p_order_id uuid,
  p_template text,
  p_extra jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
  v_payload jsonb;
begin
  select c.email into v_email
    from public.orders o
    join public.customers c on c.id = o.customer_id
   where o.id = p_order_id;
  if v_email is null or btrim(v_email) = '' then
    return null;
  end if;
  v_payload := coalesce(public.order_email_payload(p_order_id), '{}'::jsonb)
    || coalesce(p_extra, '{}'::jsonb);
  return public.enqueue_email(v_email, p_template, v_payload, p_order_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Rate limits, OTP cleanup, expiry job
-- ---------------------------------------------------------------------------

create or replace function public.hit_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_bucket is null or btrim(p_bucket) = '' or p_limit is null or p_limit <= 0
     or p_window_seconds is null or p_window_seconds <= 0 then
    return false;
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits (bucket, window_start, count, updated_at)
  values (p_bucket, v_window, 1, now())
  on conflict (bucket, window_start)
  do update set count = public.rate_limits.count + 1, updated_at = now()
  returning count into v_count;
  return v_count <= p_limit;
end;
$$;

create or replace function public.cleanup_expired_verifications()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted integer;
begin
  delete from public.email_verifications where expires_at < now();
  get diagnostics v_deleted = row_count;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  return v_deleted;
end;
$$;

create or replace function public.expire_unpaid_orders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_count integer := 0;
begin
  for v_order in
    select * from public.orders
     where status = 'awaiting_payment'
       and expires_at is not null
       and expires_at < now()
       and balance_requested_at is null
     order by created_at
       for update skip locked
  loop
    update public.orders
       set status = 'expired',
           cancelled_at = coalesce(cancelled_at, now())
     where id = v_order.id;
    insert into public.order_events (order_id, type, from_value, to_value, note, actor_kind)
    values (v_order.id, 'status_changed', 'awaiting_payment', 'expired',
            'Unpaid order expired automatically', 'system');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- place_online_order: atomic website checkout (prices/availability/capacity)
-- ---------------------------------------------------------------------------

create or replace function public.place_online_order(p_payload jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_branch public.branches%rowtype;
  v_slot public.time_slots%rowtype;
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
  v_item record;
  v_addon record;
  v_option record;
  v_variant record;
  v_addon_variant record;
  v_item_id uuid;
  v_main_item_id uuid;
  v_qty numeric(12,3);
  v_addon_qty numeric(12,3);
  v_total_addon_qty numeric(12,3);
  v_subtotal numeric(12,2) := 0;
  v_line numeric(12,2);
  v_cost numeric(12,2);
  v_max_lead integer := 0;
  v_earliest_date date;
  v_total numeric(12,2);
  v_min_required numeric(12,2);
  v_pickup_pct numeric := 50;
  v_peak boolean := false;
  v_expiry_hours numeric := 24;
  v_notes text;
  v_option_id uuid;
  v_option_name text;
  v_addon_applies uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid order request';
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

  -- Capacity enforcement (strict on the storefront; admin/staff flows keep warnings).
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

  if jsonb_typeof(p_payload->'items') is distinct from 'array'
     or jsonb_array_length(coalesce(p_payload->'items', '[]'::jsonb)) = 0 then
    raise exception 'Add at least one item to your order';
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

  select coalesce((value #>> '{}')::boolean, false) into v_peak
    from public.settings where key = 'peak_mode';
  select coalesce((value #>> '{}')::numeric, 24) into v_expiry_hours
    from public.settings where key = case when coalesce(v_peak, false)
      then 'unpaid_expiry_hours_peak' else 'unpaid_expiry_hours' end;

  insert into public.orders (
    order_no, branch_id, source, customer_id, status, payment_status,
    fulfillment_type, fulfillment_date, slot_id, recipient_name, recipient_mobile,
    card_message, special_instructions, discount_total, delivery_fee,
    delivery_fee_status, other_charges, min_payment_required, tracking_token,
    expires_at, created_by
  ) values (
    v_order_no, v_branch.id, 'website', v_customer_id, 'awaiting_payment', 'unpaid',
    v_fulfillment, v_date, v_slot.id, v_recipient_name, v_recipient_mobile,
    v_card_message, v_special_instructions, 0, 0,
    case when v_fulfillment = 'delivery' then 'pending' else 'not_applicable' end,
    0, 0, v_token, now() + make_interval(hours => v_expiry_hours::integer), null
  ) returning * into v_order;

  -- Items: price comes only from catalog data, never from the browser.
  for v_item in
    select value as item, ordinality
      from jsonb_array_elements(p_payload->'items') with ordinality
  loop
    begin
      select v.id, v.sku, v.name as variant_name, v.price, v.misc_cost, v.manual_unit_cost,
             v.is_active, p.id as product_id, p.name as product_name, p.is_addon,
             p.is_visible_online, p.status as product_status, p.is_sold_out,
             p.lead_time_hours, p.available_from, p.available_to,
             p.category_id, c.is_visible_online as category_visible,
             c.archived_at as category_archived
        into v_variant
        from public.product_variants v
        join public.products p on p.id = v.product_id
        join public.categories c on c.id = p.category_id
       where v.id = (v_item.item->>'variant_id')::uuid;
    exception when others then
      raise exception 'Choose a valid product for every cart item';
    end;
    if not found
       or not v_variant.is_active
       or v_variant.product_status <> 'active'
       or not v_variant.is_visible_online
       or not v_variant.category_visible
       or v_variant.category_archived is not null then
      raise exception 'One of the selected products is no longer available';
    end if;
    if v_variant.is_addon then
      raise exception 'Add-on products must be chosen as add-ons';
    end if;
    if v_variant.is_sold_out then
      raise exception '% is sold out', v_variant.product_name;
    end if;
    if (v_variant.available_from is not null and v_date < v_variant.available_from)
       or (v_variant.available_to is not null and v_date > v_variant.available_to) then
      raise exception '% is not available on the selected date', v_variant.product_name;
    end if;

    v_qty := coalesce((v_item.item->>'qty')::numeric, 0);
    if v_qty <= 0 or v_qty > 100 or v_qty <> trunc(v_qty) then
      raise exception 'Enter a valid whole-number quantity';
    end if;
    v_max_lead := greatest(v_max_lead, coalesce(v_variant.lead_time_hours, 0));

    select coalesce(sum(ri.quantity * m.unit_cost), 0) into v_cost
      from public.recipe_items ri
      join public.materials m on m.id = ri.material_id
     where ri.variant_id = v_variant.id;
    v_cost := round(v_cost + coalesce(v_variant.misc_cost, 0), 2);
    v_notes := nullif(btrim(coalesce(v_item.item->>'customization_notes', '')), '');
    v_line := round(v_qty * v_variant.price, 2);

    insert into public.order_items (
      order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
      qty, catalog_price, unit_price, line_total, unit_cost_snap,
      fulfillment_mode, is_custom, customization_notes, created_by
    ) values (
      v_order.id, v_variant.id, v_variant.product_name, v_variant.variant_name, v_variant.sku,
      v_qty, v_variant.price, v_variant.price, v_line, v_cost,
      'made_to_order', v_notes is not null, v_notes, null
    ) returning id into v_main_item_id;

    insert into public.order_item_materials (order_item_id, material_id, qty)
    select v_main_item_id, ri.material_id, ri.quantity * v_qty
      from public.recipe_items ri
     where ri.variant_id = v_variant.id
    on conflict (order_item_id, material_id) do nothing;

    v_subtotal := v_subtotal + v_line;

    -- Selected option groups (single/multi) -> order_item_options snapshot.
    if jsonb_typeof(v_item.item->'options') = 'array' then
      for v_option in
        select value as opt from jsonb_array_elements(v_item.item->'options')
      loop
        begin
          v_option_id := (v_option.opt->>'option_id')::uuid;
        exception when others then
          v_option_id := null;
        end;
        if v_option_id is null then
          raise exception 'Choose a valid option';
        end if;
        select o.name, og.applies_to_category_id
          into v_option_name, v_addon_applies
          from public.options o
          join public.option_groups og on og.id = o.group_id
         where o.id = v_option_id
           and o.is_active and og.is_active
           and (og.applies_to_category_id is null or og.applies_to_category_id = v_variant.category_id);
        if not found then
          raise exception 'Choose a valid option';
        end if;
        insert into public.order_item_options (order_item_id, option_id, option_name_snap)
        values (v_main_item_id, v_option_id, v_option_name);
      end loop;
    end if;

    -- Add-ons are expanded into their own counted order lines so production,
    -- totals, reports and COGS all treat them consistently.
    if jsonb_typeof(v_item.item->'addons') = 'array' then
      for v_addon in
        select value as addon from jsonb_array_elements(v_item.item->'addons')
      loop
        begin
          select v.id, v.sku, v.name as variant_name, v.price, v.misc_cost, v.manual_unit_cost,
                 v.is_active, p.id as product_id, p.name as product_name, p.is_addon,
                 p.is_visible_online, p.status as product_status, p.is_sold_out,
                 p.lead_time_hours, p.available_from, p.available_to
            into v_addon_variant
            from public.product_variants v
            join public.products p on p.id = v.product_id
           where v.id = (v_addon.addon->>'variant_id')::uuid;
        exception when others then
          raise exception 'Choose a valid add-on';
        end;
        if not found
           or not v_addon_variant.is_active
           or v_addon_variant.product_status <> 'active'
           or not v_addon_variant.is_addon
           or not v_addon_variant.is_visible_online then
          raise exception 'One of the selected add-ons is no longer available';
        end if;
        if v_addon_variant.is_sold_out then
          raise exception '% is sold out', v_addon_variant.product_name;
        end if;
        if (v_addon_variant.available_from is not null and v_date < v_addon_variant.available_from)
           or (v_addon_variant.available_to is not null and v_date > v_addon_variant.available_to) then
          raise exception '% is not available on the selected date', v_addon_variant.product_name;
        end if;
        v_addon_qty := coalesce((v_addon.addon->>'qty')::numeric, 1);
        if v_addon_qty <= 0 or v_addon_qty > 100 or v_addon_qty <> trunc(v_addon_qty) then
          raise exception 'Enter a valid add-on quantity';
        end if;
        v_total_addon_qty := v_qty * v_addon_qty;
        v_cost := round(coalesce(v_addon_variant.manual_unit_cost, 0)
          + coalesce(v_addon_variant.misc_cost, 0), 2);
        v_line := round(v_total_addon_qty * v_addon_variant.price, 2);

        insert into public.order_items (
          order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
          qty, catalog_price, unit_price, line_total, unit_cost_snap,
          fulfillment_mode, created_by
        ) values (
          v_order.id, v_addon_variant.id, v_addon_variant.product_name,
          v_addon_variant.variant_name, v_addon_variant.sku,
          v_total_addon_qty, v_addon_variant.price, v_addon_variant.price, v_line, v_cost,
          'counted', null
        ) returning id into v_item_id;

        insert into public.order_item_addons (
          order_item_id, addon_variant_id, qty, unit_price, unit_cost_snap
        ) values (
          v_main_item_id, v_addon_variant.id, v_total_addon_qty,
          v_addon_variant.price, v_cost
        );

        v_subtotal := v_subtotal + v_line;
      end loop;
    end if;
  end loop;

  if v_subtotal <= 0 then
    raise exception 'Your order has no items';
  end if;

  -- Lead time is date-based: the earliest fulfillment date is today + max lead hours.
  v_earliest_date := ((now() at time zone 'Asia/Manila')
    + make_interval(hours => v_max_lead))::date;
  if v_date < v_earliest_date then
    raise exception 'Choose a fulfillment date on or after %',
      to_char(v_earliest_date, 'FMMonth FMDD, YYYY');
  end if;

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

  select coalesce((value #>> '{}')::numeric, 50) into v_pickup_pct
    from public.settings where key = 'pickup_min_downpayment_pct';
  if v_fulfillment = 'delivery' then
    v_min_required := round(v_order.total, 2);
  else
    v_min_required := round(ceil(v_order.total * coalesce(v_pickup_pct, 50) / 100.0), 2);
  end if;

  update public.orders set
    min_payment_required = v_min_required,
    expires_at = now() + make_interval(hours => v_expiry_hours::integer)
  where id = v_order.id
  returning * into v_order;

  insert into public.order_events (order_id, type, to_value, note, actor_kind)
  values (
    v_order.id, 'created', 'awaiting_payment',
    'Website order placed · ' || v_fulfillment, 'customer'
  );

  perform public.enqueue_order_customer_email(
    v_order.id,
    'order_received',
    jsonb_build_object(
      'amount_due', to_char(v_min_required, 'FM999999990.00'),
      'tracking_token', v_order.tracking_token
    )
  );

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payment verification trigger: every payment path (customer/verify_payment,
-- staff record_staff_payment, rider remittance) recalculates, promotes website
-- orders when the minimum is verified, and queues FR-EML-03 emails.
-- ---------------------------------------------------------------------------

create or replace function public.payments_after_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_promoted boolean := false;
  v_note text;
begin
  if TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status then
    return NEW;
  end if;

  if NEW.status = 'verified' then
    if TG_OP = 'UPDATE' and OLD.status = 'verified' then
      return NEW;
    end if;
    perform public.recalc_order_totals(NEW.order_id);
    select * into v_order from public.orders where id = NEW.order_id for update;
    if v_order.status = 'awaiting_payment'
       and v_order.source = 'website'
       and v_order.amount_paid >= v_order.min_payment_required then
      perform public.assign_shelf_code(v_order.id);
      update public.orders set
        status = 'confirmed',
        confirmed_at = coalesce(confirmed_at, now()),
        expires_at = null
      where id = v_order.id;
      insert into public.order_events (
        order_id, type, from_value, to_value, note, actor_kind
      ) values (
        v_order.id, 'status_changed', 'awaiting_payment', 'confirmed',
        'Minimum payment verified — order auto-confirmed', 'system'
      );
      v_promoted := true;
    end if;
    if NEW.kind = 'payment' then
      v_note := case when v_promoted
        then 'Your order is now confirmed (minimum payment verified).'
        else 'Payment verified.' end;
      perform public.enqueue_order_customer_email(
        NEW.order_id,
        'payment_verified',
        jsonb_build_object('note', v_note)
      );
    end if;
  elsif NEW.status = 'rejected' then
    if TG_OP = 'UPDATE' and OLD.status = 'rejected' then
      return NEW;
    end if;
    if NEW.kind = 'payment' then
      perform public.enqueue_order_customer_email(
        NEW.order_id,
        'payment_rejected',
        jsonb_build_object('reason', coalesce(NEW.rejection_reason, 'Please check your payment details.'))
      );
    end if;
  end if;

  return NEW;
end;
$$;

create trigger trg_payments_status_notifications
  after insert or update of status on public.payments
  for each row execute function public.payments_after_status_change();

-- ---------------------------------------------------------------------------
-- Order status emails (FR-EML-06 / FR-EML-07) — peak minimal-email rules are
-- applied inside enqueue_email().
-- ---------------------------------------------------------------------------

create or replace function public.orders_status_email()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.status is distinct from OLD.status then
    if NEW.status = 'ready' and NEW.fulfillment_type = 'pickup' then
      perform public.enqueue_order_customer_email(NEW.id, 'ready_for_pickup', '{}'::jsonb);
    elsif NEW.status = 'out_for_delivery' then
      perform public.enqueue_order_customer_email(NEW.id, 'out_for_delivery', '{}'::jsonb);
    elsif NEW.status = 'cancelled' then
      perform public.enqueue_order_customer_email(
        NEW.id, 'order_cancelled',
        jsonb_build_object('reason', coalesce(NEW.cancel_reason, 'Cancelled by the shop'))
      );
    elsif NEW.status = 'expired' then
      perform public.enqueue_order_customer_email(NEW.id, 'order_expired', '{}'::jsonb);
    end if;
  end if;
  return NEW;
end;
$$;

create trigger trg_orders_status_email
  after update of status on public.orders
  for each row execute function public.orders_status_email();

