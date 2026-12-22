-- D-70 shelf-code guard assertions (rolled back):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261223000021_order_shelf_code.sql
begin;
do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_cat uuid;
  v_product uuid;
  v_variant uuid;
  v_slot uuid;
  v_order uuid;
  v_shelf text;
  v_order_row public.orders%rowtype;
  v_other public.orders%rowtype;
begin
  insert into public.branches (code, name, is_active, accepts_online_pickup)
  values ('D70T', 'D70 Test Branch', true, true) returning id into v_branch;
  insert into public.staff_profiles (email, full_name, is_active)
  values ('d70-owner@test.local', 'D70 Owner', true) returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);
  insert into public.categories (code, name, slug, sort_order, is_visible_online)
  values ('ZY', 'D70 Test Cat', 'd70-test-cat', 99, true) returning id into v_cat;
  insert into public.products (category_id, product_no, name, slug, status, is_visible_online)
  values (v_cat, 1, 'D70 Bouquet', 'd70-bouquet', 'active', true) returning id into v_product;
  insert into public.product_variants (product_id, variant_no, sku, name, price, is_active)
  values (v_product, 1, 'ZY-0001-01', 'Standard', 100, true) returning id into v_variant;
  select id into v_slot from public.time_slots where is_active order by sort_order limit 1;

  -- Inserting a confirmed order without shelf_no gets a shelf code automatically.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, tracking_token, confirmed_at, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'walk_in', 'confirmed', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date, v_slot,
    public.generate_tracking_token(), now(), v_owner
  ) returning id into v_order;
  -- AFTER triggers run after INSERT RETURNING, so re-read the row.
  select * into v_order_row from public.orders where id = v_order;
  if v_order_row.shelf_no is null then
    raise exception 'D70 TEST: trigger did not assign shelf code on confirmed insert';
  end if;

  -- Awaiting payment stays without a shelf code; confirmation assigns one.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, tracking_token, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'website', 'awaiting_payment', 'unpaid',
    'delivery', (now() at time zone 'Asia/Manila')::date, v_slot,
    public.generate_tracking_token(), null
  ) returning * into v_other;
  if v_other.shelf_no is not null then
    raise exception 'D70 TEST: awaiting_payment should not get shelf code';
  end if;
  update public.orders set status = 'confirmed', confirmed_at = now() where id = v_other.id;
  select * into v_other from public.orders where id = v_other.id;
  if v_other.shelf_no is null then
    raise exception 'D70 TEST: status update to confirmed did not assign shelf code';
  end if;

  -- Cancelled/expired order does not get a shelf code.
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, slot_id, tracking_token, created_by
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'website', 'expired', 'unpaid',
    'pickup', (now() at time zone 'Asia/Manila')::date, v_slot,
    public.generate_tracking_token(), null
  ) returning * into v_order_row;
  if v_order_row.shelf_no is not null then
    raise exception 'D70 TEST: expired order should not get shelf code';
  end if;

  raise notice 'D-70 ORDER SHELF CODE SQL CHECKS PASSED';
end;
$$;
rollback;
