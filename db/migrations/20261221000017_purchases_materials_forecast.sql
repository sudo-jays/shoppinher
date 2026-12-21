-- MVP-3 step 17b (D-63): restock purchases and moving-average material cost (FR-INV-04).
--
-- `purchases` / `purchase_lines` are append-only records of a restock event.
-- The atomic `record_purchase` function validates buyer/account/branch,
-- converts purchase units to stock units, appends `material_movements` rows
-- (`type='purchase'`), updates `materials.unit_cost` with the global
-- moving-average cost (DESIGN §11.3), and posts a cash-out movement when paid
-- from the branch cash drawer (requires an open cash session, FR-FIN-01/04).

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete set null,
  purchased_at timestamptz not null default now(),
  paid_from_account uuid not null references public.money_accounts(id) on delete restrict,
  total numeric(12,2) not null default 0 check (total >= 0),
  receipt_path text,
  cash_session_id uuid references public.cash_sessions(id) on delete set null,
  notes text,
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);

create index purchases_branch_purchased_idx
  on public.purchases (branch_id, purchased_at desc, created_at desc);
create index purchases_supplier_idx on public.purchases (supplier_id);

create table public.purchase_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete restrict,
  material_id uuid not null references public.materials(id) on delete restrict,
  qty_purchase_unit numeric(12,3) not null check (qty_purchase_unit > 0),
  line_cost numeric(12,2) not null default 0 check (line_cost >= 0),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index purchase_lines_purchase_idx on public.purchase_lines (purchase_id);
create index purchase_lines_material_idx on public.purchase_lines (material_id);

create trigger trg_purchases_no_mutation
  before update or delete on public.purchases
  for each row execute function public.prevent_ledger_mutation();
create trigger trg_purchases_audit after insert on public.purchases
  for each row execute function public.audit_trigger('id');

create trigger trg_purchase_lines_no_mutation
  before update or delete on public.purchase_lines
  for each row execute function public.prevent_ledger_mutation();
create trigger trg_purchase_lines_audit after insert on public.purchase_lines
  for each row execute function public.audit_trigger('id');

-- ---------------------------------------------------------------------------
-- Atomic purchase recording (FR-INV-04)
-- ---------------------------------------------------------------------------

create or replace function public.record_purchase(
  p_branch_id uuid,
  p_supplier_id uuid,
  p_purchased_at timestamptz,
  p_paid_from_account_id uuid,
  p_notes text,
  p_receipt_path text,
  p_lines jsonb,
  p_actor uuid
) returns public.purchases
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_purchase public.purchases%rowtype;
  v_material public.materials%rowtype;
  v_account public.money_accounts%rowtype;
  v_session_id uuid;
  v_supplier_name text;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_receipt text := nullif(btrim(coalesce(p_receipt_path, '')), '');
  v_purchased_at timestamptz := coalesce(p_purchased_at, now());
  v_line jsonb;
  v_total numeric(12,2) := 0;
  v_qty numeric(12,3);
  v_line_cost numeric(12,2);
  v_qty_stock numeric(12,3);
  v_purchase_cost numeric(12,2);
  v_old_cost numeric(12,2);
  v_on_hand numeric(14,3);
  v_new_cost numeric(12,2);
  v_material_id_text text;
  v_material_id uuid;
  v_reason text;
begin
  if not public.staff_has_branch_role(p_actor, p_branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier assigned to this branch can record purchases';
  end if;

  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Branch not found or inactive';
  end if;

  select * into v_account
    from public.money_accounts
   where id = p_paid_from_account_id and is_active;
  if not found then
    raise exception 'Choose an active paid-from account';
  end if;
  if v_account.kind = 'cash_drawer' then
    if v_account.branch_id <> p_branch_id then
      raise exception 'The cash drawer account must belong to this branch';
    end if;
    select id into v_session_id
      from public.cash_sessions
     where branch_id = p_branch_id and status = 'open'
     limit 1;
    if v_session_id is null then
      raise exception 'Open a cash drawer for this branch before recording a cash-paid purchase';
    end if;
  end if;

  if p_supplier_id is not null then
    select name into v_supplier_name
      from public.suppliers where id = p_supplier_id;
    if v_supplier_name is null then
      raise exception 'Supplier not found';
    end if;
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one purchase line';
  end if;

  -- Validate all lines and compute the purchase total before inserting.
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_material_id_text := btrim(coalesce(v_line->>'material_id', ''));
    if v_material_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Choose a material for every purchase line';
    end if;
    v_material_id := v_material_id_text::uuid;
    if not exists (select 1 from public.materials where id = v_material_id and is_active) then
      raise exception 'Material not found or inactive';
    end if;

    if btrim(coalesce(v_line->>'qty_purchase_unit', '')) !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception 'Purchase quantity must be greater than 0';
    end if;
    v_qty := round((v_line->>'qty_purchase_unit')::numeric, 3);
    if v_qty is null or v_qty <= 0 then
      raise exception 'Purchase quantity must be greater than 0';
    end if;

    if btrim(coalesce(v_line->>'line_cost', '')) !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception 'Line cost must be 0 or more';
    end if;
    v_line_cost := round((v_line->>'line_cost')::numeric, 2);
    if v_line_cost is null or v_line_cost < 0 then
      raise exception 'Line cost must be 0 or more';
    end if;

    v_total := round(v_total + v_line_cost, 2);
  end loop;

  insert into public.purchases (
    branch_id, supplier_id, purchased_at, paid_from_account, total,
    receipt_path, cash_session_id, notes, created_by
  ) values (
    p_branch_id, p_supplier_id, v_purchased_at, p_paid_from_account_id, v_total,
    v_receipt, v_session_id, v_notes, p_actor
  ) returning * into v_purchase;

  v_reason := coalesce(
    v_notes,
    'Restock purchase' || case when v_supplier_name is not null then ' · ' || v_supplier_name else '' end
  );

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_material_id := (v_line->>'material_id')::uuid;
    v_qty := round((v_line->>'qty_purchase_unit')::numeric, 3);
    v_line_cost := round((v_line->>'line_cost')::numeric, 2);

    select * into v_material
      from public.materials
     where id = v_material_id
     for update;
    if not found then
      raise exception 'Material not found or inactive';
    end if;

    v_qty_stock := round(v_qty * v_material.units_per_purchase, 3);
    if v_qty_stock <= 0 then
      raise exception 'Purchase quantity converts to 0 stock units';
    end if;
    v_purchase_cost := round(v_line_cost / v_qty_stock, 2);
    v_old_cost := v_material.unit_cost;

    -- D-28: material cost is global (not per branch); moving average uses
    -- total on-hand across branches before this purchase line.
    select coalesce(sum(qty), 0) into v_on_hand
      from public.material_movements
     where material_id = v_material_id;
    if v_on_hand <= 0 or v_on_hand + v_qty_stock <= 0 then
      v_new_cost := v_purchase_cost;
    else
      v_new_cost := round(
        (v_on_hand * v_old_cost + v_qty_stock * v_purchase_cost) / (v_on_hand + v_qty_stock),
        2
      );
    end if;

    update public.materials set unit_cost = v_new_cost where id = v_material_id;

    insert into public.purchase_lines (
      purchase_id, material_id, qty_purchase_unit, line_cost, created_by
    ) values (
      v_purchase.id, v_material_id, v_qty, v_line_cost, p_actor
    );

    insert into public.material_movements (
      branch_id, material_id, type, qty, unit_cost, ref_type, ref_id,
      reason, occurred_at, created_by
    ) values (
      p_branch_id, v_material_id, 'purchase', v_qty_stock, v_purchase_cost,
      'purchase', v_purchase.id, v_reason, v_purchased_at, p_actor
    );
  end loop;

  if v_session_id is not null and v_total > 0 then
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_session_id, 'purchase', -v_total, 'purchase', v_purchase.id, p_actor
    );
  end if;

  return v_purchase;
end;
$$;
