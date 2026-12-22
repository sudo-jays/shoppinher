-- D-71 (owner workflow review 2026-12-24):
--   * minimum downpayment rule becomes one configurable amount (default ₱500)
--     for online orders and staff New Order; recalc_order_totals is the single
--     source of min_payment_required, and payment verification auto-confirms
--     any awaiting_payment order once verified payments reach the minimum;
--   * rider pickup guards: no auto-start, delivery address completeness guard,
--     unconfirmed orders cannot be claimed, and an explicit rider_undo_pickup
--     function reverses an accidental pickup before proof/delivery/remittance;
--   * customer-facing payment method label separates rider remittance method
--     (shop accounting) from what the customer actually paid (cash on delivery).

insert into public.settings (key, value) values ('min_downpayment_amount', '500'::jsonb)
on conflict (key) do nothing;
delete from public.settings where key = 'pickup_min_downpayment_pct';

alter table public.payments
  add column if not exists customer_method_label text;

do $$
begin
  perform set_config('app.allow_payment_status_update', 'on', true);
  update public.payments
     set customer_method_label = 'Cash on delivery'
   where submitted_by_kind = 'rider'
     and kind = 'payment'
     and customer_method_label is null;
  perform set_config('app.allow_payment_status_update', 'off', true);
end;
$$;

create or replace function public.min_downpayment_amount()
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select greatest(coalesce((
    select (value #>> '{}')::numeric
      from public.settings
     where key = 'min_downpayment_amount'
  ), 500), 0);
$$;

create or replace function public.calculate_min_payment(p_total numeric)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when coalesce(p_total, 0) <= 0 then 0::numeric
    else least(round(p_total, 2), round(public.min_downpayment_amount(), 2))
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
  v_rider_due numeric(12,2);
  v_customer_paid numeric(12,2);
  v_status text;
  v_min numeric(12,2);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  select coalesce(sum(line_total), 0) into v_subtotal
    from public.order_items
   where order_id = p_order_id and voided_at is null;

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

  v_min := public.calculate_min_payment(v_total);

  update public.orders set
    subtotal = v_subtotal,
    total = v_total,
    amount_paid = v_paid,
    balance = v_total - v_customer_paid,
    rider_collect_due = v_rider_due,
    min_payment_required = v_min,
    payment_status = v_status
  where id = p_order_id
  returning * into v_order;

  update public.deliveries
     set cod_amount = greatest(v_order.balance, 0)
   where order_id = p_order_id
     and status in ('pending', 'assigned', 'out_for_delivery');

  return v_order;
end;
$$;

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

  v_min_required := public.calculate_min_payment(v_order.total);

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
    (v_from = 'quote_pending' and p_to in ('quoted', 'cancelled')) or
    (v_from = 'quoted' and p_to in ('quote_pending', 'awaiting_payment', 'cancelled')) or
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
      verified_at, cash_session_id, rider_remittance_id, customer_method_label
    ) values (
      v_payment_no, v_order.id, v_order.branch_id, v_rem.method_id, 'payment',
      v_item.amount, v_rem.reference_no, now(), 'verified', 'rider',
      v_rem.rider_id, p_verifier, now(), v_session_id, v_rem.id, 'Cash on delivery'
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
  if v_order.status in ('awaiting_payment', 'quote_pending', 'quoted') then
    raise exception 'This order is not confirmed yet — staff must confirm the payment first';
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
  if coalesce(btrim(v_delivery.address_line), '') = ''
     or coalesce(btrim(v_delivery.barangay), '') = ''
     or coalesce(btrim(v_delivery.municipality), '') = '' then
    raise exception 'Delivery address is incomplete — ask staff to complete the address before pickup';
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

create or replace function public.rider_undo_pickup(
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
  if v_order.status in ('completed', 'cancelled', 'expired') then
    raise exception 'This order is already closed';
  end if;
  if v_order.status <> 'out_for_delivery' or v_delivery.status <> 'out_for_delivery' then
    raise exception 'Only an order that is out for delivery can undo pickup';
  end if;
  if exists (
    select 1 from public.attachments
     where owner_type = 'delivery' and owner_id = v_delivery.id and kind = 'delivery_proof'
  ) then
    raise exception 'Delivery proof is already attached — pickup cannot be undone';
  end if;
  if coalesce(v_delivery.collected_amount, 0) > 0 then
    raise exception 'Cash was already recorded — pickup cannot be undone';
  end if;
  if exists (
    select 1 from public.rider_remittance_items where delivery_id = v_delivery.id
  ) then
    raise exception 'This delivery is already in a remittance — pickup cannot be undone';
  end if;

  update public.orders set status = 'ready'
  where id = p_order_id
  returning * into v_order;

  update public.deliveries set
    status = 'assigned',
    dispatched_at = null,
    cod_amount = greatest(v_order.balance, 0)
  where id = v_delivery.id;

  insert into public.order_events (
    order_id, type, from_value, to_value, note, actor_kind, actor_user_id, actor_rider_id
  ) values (
    p_order_id,
    'status_changed',
    'out_for_delivery',
    'ready',
    'Pickup undone by rider ' || v_rider.full_name,
    'rider',
    null::uuid,
    p_rider_id
  );

  return public.recalc_order_totals(p_order_id);
end;
$$;

-- Backfill active order minimums to the new configurable downpayment rule.
update public.orders
   set min_payment_required = public.calculate_min_payment(total)
 where status in ('awaiting_payment', 'confirmed', 'in_production', 'ready', 'out_for_delivery');
