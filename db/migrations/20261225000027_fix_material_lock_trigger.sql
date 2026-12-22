-- D-78 follow-up: fix order_item_materials_lock_guard trigger for INSERT/DELETE.
-- A CASE expression referencing OLD/NEW in an untaken branch fails in PL/pgSQL
-- ("record old/new is not assigned yet"), which broke quote draft material
-- inserts/deletes. Use explicit IF branches returning OLD on DELETE and NEW
-- otherwise.

create or replace function public.order_item_materials_lock_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_item_id uuid;
  v_locked uuid;
begin
  if TG_OP = 'DELETE' then
    v_item_id := OLD.order_item_id;
  else
    v_item_id := NEW.order_item_id;
  end if;
  select locked_by_quote_id into v_locked from public.order_items where id = v_item_id;
  if v_locked is not null then
    raise exception 'Accepted quote recipe lines are locked';
  end if;
  if TG_OP = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;
