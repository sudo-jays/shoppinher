-- D-70: every order entering the active fulfillment pipeline must have a
-- shelf code (tags print, sorting and lookup rely on it). Existing active
-- orders without a shelf code are backfilled; future orders get one via an
-- AFTER INSERT / UPDATE OF status trigger.
--
-- Root cause of SH-261221-015 tags 404: legacy/direct-fixture active orders
-- could reach confirmed/in_production/ready/out_for_delivery with shelf_no
-- still NULL, while the tags printer required shelf_no IS NOT NULL.

create or replace function public.ensure_order_shelf_code()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.shelf_no is null
     and NEW.status in ('confirmed', 'in_production', 'ready', 'out_for_delivery') then
    perform public.assign_shelf_code(NEW.id);
  end if;
  return NEW;
end;
$$;

create trigger trg_orders_ensure_shelf_code
  after insert or update of status on public.orders
  for each row execute function public.ensure_order_shelf_code();

do $$
declare
  v_order record;
  v_shelf text;
begin
  for v_order in
    select id, order_no
      from public.orders
     where shelf_no is null
       and status in ('confirmed', 'in_production', 'ready', 'out_for_delivery')
     order by created_at, id
  loop
    v_shelf := public.assign_shelf_code(v_order.id);
    raise notice 'Assigned shelf code % to active order %', v_shelf, v_order.order_no;
  end loop;
end;
$$;
