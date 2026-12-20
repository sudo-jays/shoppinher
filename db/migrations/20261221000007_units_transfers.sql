-- MVP-3 step 13: display unit production + stock transfers.

alter table public.product_units add column if not exists production_batch_id uuid;
create index if not exists product_units_batch_idx on public.product_units (production_batch_id);

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  transfer_no text not null unique,
  from_branch_id uuid not null references public.branches(id) on delete restrict,
  to_branch_id uuid not null references public.branches(id) on delete restrict,
  status text not null default 'sent' check (status in ('sent','received')),
  sent_by uuid references public.staff_profiles(user_id) on delete set null,
  sent_at timestamptz not null default now(),
  received_by uuid references public.staff_profiles(user_id) on delete set null,
  received_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  check (from_branch_id <> to_branch_id)
);

create table public.stock_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.stock_transfers(id) on delete cascade,
  material_id uuid references public.materials(id) on delete restrict,
  variant_id uuid references public.product_variants(id) on delete restrict,
  product_unit_id uuid references public.product_units(id) on delete restrict,
  qty numeric(12,3) not null check (qty > 0),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  check (
    (material_id is not null)::int +
    (variant_id is not null)::int +
    (product_unit_id is not null)::int = 1
  )
);

create index stock_transfer_lines_transfer_idx on public.stock_transfer_lines (transfer_id);
create index stock_transfers_from_idx on public.stock_transfers (from_branch_id, created_at desc);
create index stock_transfers_to_idx on public.stock_transfers (to_branch_id, created_at desc);

create trigger trg_stock_transfers_updated_at before update on public.stock_transfers
  for each row execute function public.set_updated_at();
create trigger trg_stock_transfers_audit after insert or update or delete on public.stock_transfers
  for each row execute function public.audit_trigger('id');
create trigger trg_stock_transfer_lines_audit after insert or update or delete on public.stock_transfer_lines
  for each row execute function public.audit_trigger('id');

create or replace function public.produce_units(
  p_branch_id uuid,
  p_variant_id uuid,
  p_qty integer,
  p_actor uuid,
  p_batch_id uuid
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_variant record;
  v_recipe record;
  v_on_hand numeric(12,3);
  v_needed numeric(12,3);
  v_unit_cost numeric(12,2) := 0;
  v_unit_code text;
  v_unit_id uuid;
  v_count integer := 0;
begin
  if p_qty is null or p_qty < 1 or p_qty > 200 then
    raise exception 'Quantity must be between 1 and 200';
  end if;

  select v.id, v.name, v.misc_cost, v.is_active, p.name as product_name, p.is_addon, p.status
    into v_variant
    from public.product_variants v
    join public.products p on p.id = v.product_id
    where v.id = p_variant_id
    for update of v;
  if not found then raise exception 'Variant not found'; end if;
  if not v_variant.is_active or v_variant.status <> 'active' then
    raise exception 'Variant/product is not active';
  end if;
  if v_variant.is_addon then
    raise exception 'Add-on products are counted stock, not display units';
  end if;

  if not exists (select 1 from public.recipe_items where variant_id = p_variant_id) then
    raise exception 'Add recipe materials to this variant before making display units';
  end if;

  for v_recipe in
    select ri.material_id, ri.quantity, m.name, m.stock_unit, m.unit_cost
    from public.recipe_items ri
    join public.materials m on m.id = ri.material_id
    where ri.variant_id = p_variant_id
  loop
    v_needed := v_recipe.quantity * p_qty;
    select coalesce(sum(qty), 0) into v_on_hand
      from public.material_movements
      where branch_id = p_branch_id and material_id = v_recipe.material_id;
    if v_on_hand < v_needed then
      raise exception 'Not enough % on hand: need % %, have % %',
        v_recipe.name, v_needed, v_recipe.stock_unit, v_on_hand, v_recipe.stock_unit;
    end if;
    v_unit_cost := v_unit_cost + v_recipe.quantity * v_recipe.unit_cost;

    insert into public.material_movements (
      branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
    ) values (
      p_branch_id, v_recipe.material_id, 'consumption', -v_needed, v_recipe.unit_cost,
      'unit_batch', p_batch_id, 'Made display units', p_actor
    );
  end loop;

  v_unit_cost := round(v_unit_cost + coalesce(v_variant.misc_cost, 0), 2);

  for i in 1..p_qty loop
    select public.next_code('PU', null, 'PU', 4) into v_unit_code;
    insert into public.product_units (
      unit_code, variant_id, branch_id, status, unit_cost, produced_by, created_by, production_batch_id
    ) values (
      v_unit_code, p_variant_id, p_branch_id, 'in_stock', v_unit_cost, p_actor, p_actor, p_batch_id
    ) returning id into v_unit_id;
    insert into public.finished_movements (
      branch_id, variant_id, product_unit_id, type, qty, unit_cost, ref_type, ref_id, created_by
    ) values (
      p_branch_id, p_variant_id, v_unit_id, 'produced', 1, v_unit_cost, 'unit_batch', p_batch_id, p_actor
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;
