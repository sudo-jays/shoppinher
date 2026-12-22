-- D-78 follow-up: fix place_custom_request Build your own event note.
-- In PL/pgSQL a CASE expression referencing an unassigned RECORD field in the
-- non-taken branch fails at runtime ("record ... is not assigned yet").
-- Resolve the item label once when the start type is resolved instead.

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
  v_item_label text;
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
    v_item_label := v_product.name || ' — ' || v_variant.name;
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
    v_item_label := 'Build your own — ' || v_size_tier;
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
      coalesce(v_item_label, v_start_type) || ' · ' || v_selected_count || ' option(s)',
    'customer'
  );

  return v_order;
end;
$$;
