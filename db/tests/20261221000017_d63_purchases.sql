-- D-63 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000017_d63_purchases.sql
--
-- Covers FR-INV-04 (D-63):
--   1. purchase permission (owner/cashier only);
--   2. cash-drawer purchases require an open branch cash session and post
--      a negative `purchase` cash movement;
--   3. purchase lines convert purchase units -> stock units and append
--      `material_movements` `purchase` rows;
--   4. global moving-average `materials.unit_cost` update (including zero
--      on-hand fallback and non-cash purchases leaving the drawer untouched);
--   5. append-only guards on purchases/purchase_lines/material_movements.

begin;

do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_cashier uuid;
  v_florist uuid;
  v_supplier uuid;
  v_category uuid;
  v_rose uuid;
  v_ribbon uuid;
  v_account_cash uuid;
  v_account_gcash uuid;
  v_session public.cash_sessions%rowtype;
  v_purchase public.purchases%rowtype;
  v_purchase_cash uuid;
  v_purchase_gcash uuid;
  v_count integer;
  v_cost numeric(12,2);
  v_expected numeric(12,2);
  v_bad boolean;
begin
  insert into public.branches (code, name, is_active)
  values ('D63T', 'D63 Test Branch', true)
  returning id into v_branch;

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d63-owner@test.local', 'D63 Test Owner', true)
  returning user_id into v_owner;
  insert into public.staff_roles (user_id, role) values (v_owner, 'owner');
  insert into public.staff_branches (user_id, branch_id) values (v_owner, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d63-cashier@test.local', 'D63 Test Cashier', true)
  returning user_id into v_cashier;
  insert into public.staff_roles (user_id, role) values (v_cashier, 'cashier');
  insert into public.staff_branches (user_id, branch_id) values (v_cashier, v_branch);

  insert into public.staff_profiles (email, full_name, is_active)
  values ('d63-florist@test.local', 'D63 Test Florist', true)
  returning user_id into v_florist;
  insert into public.staff_roles (user_id, role) values (v_florist, 'florist');
  insert into public.staff_branches (user_id, branch_id) values (v_florist, v_branch);

  insert into public.material_categories (name, sort_order)
  values ('D63 Test Materials', 99)
  returning id into v_category;

  insert into public.suppliers (name, contact)
  values ('D63 Test Supplier', '09000000000')
  returning id into v_supplier;

  insert into public.materials (
    category_id, name, stock_unit, purchase_unit, units_per_purchase,
    unit_cost, reorder_level, is_active
  ) values (
    v_category, 'D63 Rose', 'stem', 'bunch', 20, 40, 5, true
  ) returning id into v_rose;
  insert into public.materials (
    category_id, name, stock_unit, purchase_unit, units_per_purchase,
    unit_cost, reorder_level, is_active
  ) values (
    v_category, 'D63 Ribbon', 'pc', 'roll', 10, 10, 5, true
  ) returning id into v_ribbon;

  -- Existing global stock: 10 roses @ ₱40 on hand before the purchase.
  insert into public.material_movements (
    branch_id, material_id, type, qty, unit_cost, reason
  ) values (v_branch, v_rose, 'opening', 10, 40, 'D63 test opening');

  select id into v_account_cash
    from public.money_accounts
   where kind = 'cash_drawer' and branch_id = v_branch;
  select id into v_account_gcash
    from public.money_accounts
   where kind = 'ewallet' and name = 'GCash';
  if v_account_cash is null or v_account_gcash is null then
    raise exception 'D63 TEST: missing cash drawer or GCash money account';
  end if;

  -- 1. Florist is rejected.
  begin
    perform public.record_purchase(
      v_branch, v_supplier, now(), v_account_cash, null, null,
      jsonb_build_array(jsonb_build_object(
        'material_id', v_rose, 'qty_purchase_unit', 1, 'line_cost', 1200
      )),
      v_florist
    );
    raise exception 'D63 TEST: florist was allowed to record a purchase';
  exception when others then
    if sqlerrm like 'D63 TEST:%' then raise; end if;
  end;

  -- 2. Cash-paid purchase rejected while no cash session is open.
  begin
    perform public.record_purchase(
      v_branch, v_supplier, now(), v_account_cash, null, null,
      jsonb_build_array(jsonb_build_object(
        'material_id', v_rose, 'qty_purchase_unit', 1, 'line_cost', 1200
      )),
      v_cashier
    );
    raise exception 'D63 TEST: cash purchase without an open drawer was allowed';
  exception when others then
    if sqlerrm like 'D63 TEST:%' then raise; end if;
  end;

  select * into v_session
    from public.open_cash_session(v_branch, 2000, v_cashier);

  -- 3. Cash-paid purchase: 1 bunch roses = 20 stems @ ₱1,200 (₱60/stem)
  --    moves average from ₱40 with 10 on hand -> (400 + 1200) / 30 = ₱53.33.
  --    Ribbon: 2 rolls = 20 pcs @ ₱300 (₱15/pc) with 0 on hand -> ₱15.00.
  select * into v_purchase
    from public.record_purchase(
      v_branch, v_supplier, '2026-12-21T10:00:00+08:00'::timestamptz,
      v_account_cash, 'D63 cash purchase', 'purchases/d63-receipt.png',
      jsonb_build_array(
        jsonb_build_object(
          'material_id', v_rose, 'qty_purchase_unit', 1, 'line_cost', 1200
        ),
        jsonb_build_object(
          'material_id', v_ribbon, 'qty_purchase_unit', 2, 'line_cost', 300
        )
      ),
      v_cashier
    );
  v_purchase_cash := v_purchase.id;

  if v_purchase.total <> 1500
     or v_purchase.supplier_id is distinct from v_supplier
     or v_purchase.cash_session_id is distinct from v_session.id
     or v_purchase.receipt_path is distinct from 'purchases/d63-receipt.png' then
    raise exception 'D63 TEST: cash purchase record wrong (%, %, %, %)',
      v_purchase.total, v_purchase.supplier_id, v_purchase.cash_session_id,
      v_purchase.receipt_path;
  end if;

  select count(*) into v_count
    from public.purchase_lines where purchase_id = v_purchase_cash;
  if v_count <> 2 then
    raise exception 'D63 TEST: expected 2 purchase lines, got %', v_count;
  end if;

  select unit_cost into v_cost from public.materials where id = v_rose;
  if v_cost <> 53.33 then
    raise exception 'D63 TEST: expected rose moving average 53.33, got %', v_cost;
  end if;
  select unit_cost into v_cost from public.materials where id = v_ribbon;
  if v_cost <> 15.00 then
    raise exception 'D63 TEST: expected ribbon cost 15.00, got %', v_cost;
  end if;

  select count(*) into v_count
    from public.material_movements
   where ref_type = 'purchase' and ref_id = v_purchase_cash and type = 'purchase';
  if v_count <> 2 then
    raise exception 'D63 TEST: expected 2 purchase movements, got %', v_count;
  end if;
  if not exists (
    select 1 from public.material_movements
     where ref_type = 'purchase' and ref_id = v_purchase_cash
       and material_id = v_rose and qty = 20 and unit_cost = 60
       and branch_id = v_branch
  ) then
    raise exception 'D63 TEST: rose purchase movement values wrong';
  end if;
  if not exists (
    select 1 from public.material_movements
     where ref_type = 'purchase' and ref_id = v_purchase_cash
       and material_id = v_ribbon and qty = 20 and unit_cost = 15
  ) then
    raise exception 'D63 TEST: ribbon purchase movement values wrong';
  end if;

  if (select count(*) from public.cash_movements
      where ref_type = 'purchase' and ref_id = v_purchase_cash
        and session_id = v_session.id and type = 'purchase' and amount = -1500) <> 1 then
    raise exception 'D63 TEST: purchase cash-out movement missing or wrong';
  end if;

  select round(v_session.opening_cash + coalesce(sum(amount), 0), 2)
    into v_expected
    from public.cash_movements where session_id = v_session.id;
  if v_expected <> 500 then
    raise exception 'D63 TEST: expected session cash 500, got %', v_expected;
  end if;

  -- 4. Non-cash purchase: 1 bunch roses @ ₱1,600 (₱80/stem) with 30 on
  --    hand @ ₱53.33 -> (1599.90 + 1600) / 50 = 63.998 -> ₱64.00.
  --    GCash payment must not add a cash movement to the drawer session.
  select * into v_purchase
    from public.record_purchase(
      v_branch, null, now(), v_account_gcash, 'D63 GCash purchase', null,
      jsonb_build_array(jsonb_build_object(
        'material_id', v_rose, 'qty_purchase_unit', 1, 'line_cost', 1600
      )),
      v_owner
    );
  v_purchase_gcash := v_purchase.id;

  if v_purchase.total <> 1600 or v_purchase.cash_session_id is not null then
    raise exception 'D63 TEST: non-cash purchase should not link a cash session';
  end if;
  select unit_cost into v_cost from public.materials where id = v_rose;
  if v_cost <> 64.00 then
    raise exception 'D63 TEST: expected rose moving average 64.00, got %', v_cost;
  end if;
  select count(*) into v_count
    from public.cash_movements
   where ref_type = 'purchase' and ref_id = v_purchase_gcash;
  if v_count <> 0 then
    raise exception 'D63 TEST: non-cash purchase wrote a cash movement';
  end if;
  select round(v_session.opening_cash + coalesce(sum(amount), 0), 2)
    into v_expected
    from public.cash_movements where session_id = v_session.id;
  if v_expected <> 500 then
    raise exception 'D63 TEST: GCash purchase changed drawer expected cash to %', v_expected;
  end if;

  -- 5. Empty/invalid lines rejected.
  begin
    perform public.record_purchase(
      v_branch, null, now(), v_account_gcash, null, null, '[]'::jsonb, v_owner
    );
    raise exception 'D63 TEST: empty purchase lines were allowed';
  exception when others then
    if sqlerrm like 'D63 TEST:%' then raise; end if;
  end;
  begin
    perform public.record_purchase(
      v_branch, null, now(), v_account_gcash, null, null,
      jsonb_build_array(jsonb_build_object(
        'material_id', v_rose, 'qty_purchase_unit', 0, 'line_cost', 100
      )),
      v_owner
    );
    raise exception 'D63 TEST: zero purchase quantity was allowed';
  exception when others then
    if sqlerrm like 'D63 TEST:%' then raise; end if;
  end;

  -- 6. Purchase rows and purchase ledger entries are append-only.
  v_bad := false;
  begin
    update public.purchases set total = 1 where id = v_purchase_cash;
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D63 TEST: purchase update was allowed'; end if;

  v_bad := false;
  begin
    delete from public.purchase_lines where purchase_id = v_purchase_cash;
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D63 TEST: purchase_lines delete was allowed'; end if;

  v_bad := false;
  begin
    update public.material_movements set qty = 1
     where ref_type = 'purchase' and ref_id = v_purchase_cash;
  exception when others then
    v_bad := true;
  end;
  if not v_bad then raise exception 'D63 TEST: purchase material movement update was allowed'; end if;

  raise notice 'D-63 PURCHASE SQL CHECKS PASSED';
end
$$;

rollback;
