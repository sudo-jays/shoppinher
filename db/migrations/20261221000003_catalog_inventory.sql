-- MVP-2 foundation: catalog, materials, inventory ledger, options, time slots.
-- Seeds master data from DESIGN Appendix A (categories, materials, time slots).

-- ---------------------------------------------------------------------------
-- Materials
-- ---------------------------------------------------------------------------

create table public.material_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  contact text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.material_categories(id) on delete restrict,
  name text not null check (btrim(name) <> ''),
  stock_unit text not null check (btrim(stock_unit) <> ''),
  purchase_unit text not null default 'pc',
  units_per_purchase numeric(12,3) not null default 1 check (units_per_purchase > 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  reorder_level numeric(12,3) not null default 0 check (reorder_level >= 0),
  is_perishable boolean not null default false,
  supplier_id uuid references public.suppliers(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create unique index materials_name_lower_key on public.materials (lower(name));

create table public.material_movements (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  material_id uuid not null references public.materials(id) on delete restrict,
  type text not null check (type in ('opening','purchase','consumption','wastage','adjustment','transfer_in','transfer_out','return')),
  qty numeric(12,3) not null check (qty <> 0),
  unit_cost numeric(12,2),
  ref_type text,
  ref_id uuid,
  reason text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index material_movements_branch_material_idx
  on public.material_movements (branch_id, material_id, occurred_at);
create index material_movements_material_idx on public.material_movements (material_id);

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2}$' and code not in ('SH','DL','PU','PY','CA','TR')),
  name text not null check (btrim(name) <> ''),
  slug text not null unique check (btrim(slug) <> ''),
  description text,
  image_path text,
  sort_order integer not null default 0,
  is_visible_online boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete restrict,
  product_no integer not null check (product_no >= 1),
  name text not null check (btrim(name) <> ''),
  slug text not null unique check (btrim(slug) <> ''),
  short_desc text,
  description text,
  is_visible_online boolean not null default true,
  is_available_in_pos boolean not null default true,
  is_customizable boolean not null default false,
  is_addon boolean not null default false,
  lead_time_hours integer not null default 0 check (lead_time_hours >= 0),
  available_from date,
  available_to date,
  status text not null default 'draft' check (status in ('draft','active','archived')),
  tags text[] not null default '{}',
  is_sold_out boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  unique (category_id, product_no),
  check (available_to is null or available_from is null or available_to >= available_from)
);

create index products_category_id_idx on public.products (category_id);
create index products_status_idx on public.products (status);

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  path_full text not null,
  path_thumb text,
  alt text,
  sort_order integer not null default 0,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index product_images_product_id_idx on public.product_images (product_id);
create unique index product_images_primary_key on public.product_images (product_id) where is_primary;

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_no integer not null check (variant_no >= 1),
  sku text not null unique check (sku ~ '^[A-Z]{2}-[0-9]{4}-[0-9]{2}$'),
  name text not null check (btrim(name) <> ''),
  price numeric(12,2) not null check (price >= 0),
  price_max numeric(12,2) check (price_max is null or price_max >= price),
  misc_cost numeric(12,2) not null default 0 check (misc_cost >= 0),
  manual_unit_cost numeric(12,2) check (manual_unit_cost is null or manual_unit_cost >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  unique (product_id, variant_no)
);

create index product_variants_product_id_idx on public.product_variants (product_id);

create table public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete restrict,
  quantity numeric(12,3) not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  unique (variant_id, material_id)
);

create index recipe_items_material_id_idx on public.recipe_items (material_id);

create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  input_type text not null check (input_type in ('single','multi')),
  is_required boolean not null default false,
  applies_to_category_id uuid references public.categories(id) on delete set null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create table public.options (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.option_groups(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  swatch_hex text,
  image_path text,
  material_id uuid references public.materials(id) on delete set null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index options_group_id_idx on public.options (group_id);

create table public.time_slots (
  id uuid primary key default gen_random_uuid(),
  letter text not null unique check (letter ~ '^[A-Z]$'),
  label text not null,
  start_time time not null,
  end_time time not null,
  color_hex text not null,
  color_name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  check (end_time > start_time)
);

-- ---------------------------------------------------------------------------
-- Finished goods ledger + serialized display units
-- ---------------------------------------------------------------------------

create table public.product_units (
  id uuid primary key default gen_random_uuid(),
  unit_code text not null unique,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  status text not null default 'in_stock' check (status in ('in_stock','sold','wasted','in_transit')),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  produced_at timestamptz not null default now(),
  produced_by uuid references public.staff_profiles(user_id) on delete set null,
  sold_order_item_id uuid,
  wasted_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index product_units_branch_status_idx on public.product_units (branch_id, status);

create table public.finished_movements (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_unit_id uuid references public.product_units(id) on delete set null,
  type text not null check (type in ('produced','received','sold','wasted','adjusted','transfer_in','transfer_out','returned')),
  qty numeric(12,3) not null check (qty <> 0),
  unit_cost numeric(12,2),
  ref_type text,
  ref_id uuid,
  reason text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index finished_movements_branch_variant_idx
  on public.finished_movements (branch_id, variant_id, occurred_at);

-- ---------------------------------------------------------------------------
-- Functions + triggers
-- ---------------------------------------------------------------------------

create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception '% is append-only (% is not allowed)', TG_TABLE_NAME, TG_OP;
end;
$$;

create trigger trg_material_categories_updated_at before update on public.material_categories
  for each row execute function public.set_updated_at();
create trigger trg_material_categories_audit after insert or update or delete on public.material_categories
  for each row execute function public.audit_trigger('id');

create trigger trg_suppliers_updated_at before update on public.suppliers
  for each row execute function public.set_updated_at();
create trigger trg_suppliers_audit after insert or update or delete on public.suppliers
  for each row execute function public.audit_trigger('id');

create trigger trg_materials_updated_at before update on public.materials
  for each row execute function public.set_updated_at();
create trigger trg_materials_audit after insert or update or delete on public.materials
  for each row execute function public.audit_trigger('id');

create trigger trg_material_movements_no_mutation
  before update or delete on public.material_movements
  for each row execute function public.prevent_ledger_mutation();
create trigger trg_material_movements_audit after insert on public.material_movements
  for each row execute function public.audit_trigger('id');

create trigger trg_categories_updated_at before update on public.categories
  for each row execute function public.set_updated_at();
create trigger trg_categories_audit after insert or update or delete on public.categories
  for each row execute function public.audit_trigger('id');

create trigger trg_products_updated_at before update on public.products
  for each row execute function public.set_updated_at();
create trigger trg_products_audit after insert or update or delete on public.products
  for each row execute function public.audit_trigger('id');

create trigger trg_product_images_updated_at before update on public.product_images
  for each row execute function public.set_updated_at();

create trigger trg_product_variants_updated_at before update on public.product_variants
  for each row execute function public.set_updated_at();
create trigger trg_product_variants_audit after insert or update or delete on public.product_variants
  for each row execute function public.audit_trigger('id');

create trigger trg_recipe_items_updated_at before update on public.recipe_items
  for each row execute function public.set_updated_at();
create trigger trg_recipe_items_audit after insert or update or delete on public.recipe_items
  for each row execute function public.audit_trigger('id');

create trigger trg_option_groups_updated_at before update on public.option_groups
  for each row execute function public.set_updated_at();
create trigger trg_option_groups_audit after insert or update or delete on public.option_groups
  for each row execute function public.audit_trigger('id');

create trigger trg_options_updated_at before update on public.options
  for each row execute function public.set_updated_at();
create trigger trg_options_audit after insert or update or delete on public.options
  for each row execute function public.audit_trigger('id');

create trigger trg_time_slots_updated_at before update on public.time_slots
  for each row execute function public.set_updated_at();

create trigger trg_product_units_updated_at before update on public.product_units
  for each row execute function public.set_updated_at();
create trigger trg_product_units_audit after insert or update or delete on public.product_units
  for each row execute function public.audit_trigger('id');

create trigger trg_finished_movements_no_mutation
  before update or delete on public.finished_movements
  for each row execute function public.prevent_ledger_mutation();
create trigger trg_finished_movements_audit after insert on public.finished_movements
  for each row execute function public.audit_trigger('id');

-- ---------------------------------------------------------------------------
-- Seed master data (Appendix A)
-- ---------------------------------------------------------------------------

insert into public.categories (code, name, slug, sort_order, is_visible_online) values
  ('FF', 'Fresh Flowers', 'fresh-flowers', 1, true),
  ('DF', 'Dried Flowers', 'dried-flowers', 2, true),
  ('AF', 'Assorted Flowers', 'assorted-flowers', 3, true),
  ('BL', 'Balloons', 'balloons', 4, true),
  ('CK', 'Cakes', 'cakes', 5, true),
  ('ST', 'Stuffed Toys', 'stuffed-toys', 6, true),
  ('AO', 'Other Add-ons', 'other-addons', 7, true)
on conflict (code) do nothing;

insert into public.time_slots (letter, label, start_time, end_time, color_hex, color_name, sort_order)
values
  ('A', '8:00–11:00 AM', '08:00', '11:00', '#2563EB', 'Blue', 1),
  ('B', '11:00 AM–2:00 PM', '11:00', '14:00', '#FACC15', 'Yellow', 2),
  ('C', '2:00–5:00 PM', '14:00', '17:00', '#16A34A', 'Green', 3),
  ('D', '5:00–8:00 PM', '17:00', '20:00', '#EC4899', 'Pink', 4)
on conflict (letter) do nothing;

insert into public.material_categories (name, sort_order) values
  ('Fresh Flowers', 1),
  ('Dried Flowers', 2),
  ('Balloons', 3),
  ('Wrappers, Ribbons & Others', 4)
on conflict (name) do nothing;

insert into public.materials (category_id, name, stock_unit, purchase_unit, unit_cost)
select mc.id, v.name, v.unit, v.unit, v.cost
from (
  values
    ('Fresh Flowers', 'Local Rose', 'stem', 40.00::numeric),
    ('Fresh Flowers', 'Carnations', 'stem', 70.00),
    ('Fresh Flowers', 'Cluster Carnations', 'stem', 70.00),
    ('Fresh Flowers', 'China Rose', 'stem', 150.00),
    ('Fresh Flowers', 'Mums', 'bunch', 350.00),
    ('Fresh Flowers', 'Lilies', 'stem', 500.00),
    ('Fresh Flowers', 'Sunflower', 'stem', 350.00),
    ('Fresh Flowers', 'Baby''s Breath', 'bunch', 100.00),
    ('Fresh Flowers', 'Gypsophila', 'bunch', 100.00),
    ('Dried Flowers', 'Local Fillers', 'bunch', 50.00),
    ('Dried Flowers', 'Wood Rose S', 'pc', 10.00),
    ('Dried Flowers', 'Wood Rose M', 'pc', 25.00),
    ('Dried Flowers', 'Wood Rose L', 'pc', 45.00),
    ('Dried Flowers', 'Imported Fillers', 'bunch', 100.00),
    ('Dried Flowers', 'Imported Single Stem Fillers', 'stem', 15.00),
    ('Balloons', 'Transparent Balloon', 'pc', 50.00),
    ('Balloons', 'Latex Balloon', 'pc', 5.00),
    ('Balloons', 'Foil Balloon', 'pc', 25.00),
    ('Balloons', 'Balloon Stick S', 'pc', 8.00),
    ('Balloons', 'Balloon Stick L', 'pc', 15.00),
    ('Wrappers, Ribbons & Others', 'Floral Foam', 'block', 30.00),
    ('Wrappers, Ribbons & Others', 'Plain Wrapper', 'sheet', 10.00),
    ('Wrappers, Ribbons & Others', 'Printed Wrapper', 'sheet', 15.00),
    ('Wrappers, Ribbons & Others', 'Butterfly Wrapper', 'sheet', 50.00),
    ('Wrappers, Ribbons & Others', 'Ribbon Plain', 'pc', 5.00),
    ('Wrappers, Ribbons & Others', 'Ribbon Mesh', 'pc', 10.00),
    ('Wrappers, Ribbons & Others', 'Ribbon Printed', 'pc', 8.00),
    ('Wrappers, Ribbons & Others', 'Glue Stick', 'pc', 3.00),
    ('Wrappers, Ribbons & Others', 'Scotch Tape', 'roll', 25.00),
    ('Wrappers, Ribbons & Others', 'Sticker S', 'pc', 25.00),
    ('Wrappers, Ribbons & Others', 'Sticker M', 'pc', 50.00),
    ('Wrappers, Ribbons & Others', 'Sticker L', 'pc', 100.00),
    ('Wrappers, Ribbons & Others', 'Sticker XL', 'pc', 150.00)
) as v(category_name, name, unit, cost)
join public.material_categories mc on mc.name = v.category_name
on conflict (lower(name)) do nothing;
