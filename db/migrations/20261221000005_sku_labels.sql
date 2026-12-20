-- Owner design change 2026-12-21 (D-38): generic tracked SKU labels.

alter table public.categories drop constraint if exists categories_code_check;
alter table public.categories
  add constraint categories_code_check
  check (code ~ '^[A-Z]{2}$' and code not in ('SH','DL','PU','PY','CA','TR','SL'));

create table public.sku_labels (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^SL-[0-9]{6}-[0-9]{4,}$'),
  batch_id uuid not null,
  status text not null default 'unassigned' check (status in ('unassigned','assigned','void')),
  variant_id uuid references public.product_variants(id) on delete restrict,
  product_unit_id uuid references public.product_units(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  assigned_at timestamptz,
  assigned_by uuid references public.staff_profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create index sku_labels_batch_id_idx on public.sku_labels (batch_id);
create index sku_labels_status_idx on public.sku_labels (status);

create trigger trg_sku_labels_audit
  after insert or update or delete on public.sku_labels
  for each row execute function public.audit_trigger('id');
