-- MVP-1b: never store credential material in audit_log old/new snapshots.
create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pk_cols text[];
  v_row jsonb;
  v_old jsonb;
  v_new jsonb;
  v_row_id text;
  v_actor_user_id uuid;
  v_actor_kind text;
  v_branch_id uuid;
  v_reason text;
begin
  if TG_OP = 'DELETE' then
    v_old := to_jsonb(OLD);
    v_row := v_old;
  elsif TG_OP = 'UPDATE' then
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_row := v_new;
  else
    v_new := to_jsonb(NEW);
    v_row := v_new;
  end if;

  v_pk_cols := string_to_array(coalesce(nullif(TG_ARGV[0], ''), 'id'), ',');
  select string_agg(v_row ->> btrim(col), ':' order by ord)
    into v_row_id
    from unnest(v_pk_cols) with ordinality as c(col, ord);

  -- Redact secrets from audit snapshots.
  v_old := v_old - 'password_hash' - 'token_hash';
  v_new := v_new - 'password_hash' - 'token_hash';

  begin
    v_actor_user_id := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  exception when others then
    v_actor_user_id := null;
  end;

  v_actor_kind := coalesce(nullif(current_setting('app.actor_kind', true), ''), 'system');
  if v_actor_kind not in ('staff', 'customer', 'system') then
    v_actor_kind := 'system';
  end if;

  begin
    v_branch_id := nullif(current_setting('app.branch_id', true), '')::uuid;
  exception when others then
    v_branch_id := null;
  end;

  if v_branch_id is null then
    begin
      v_branch_id := nullif(v_row ->> 'branch_id', '')::uuid;
    exception when others then
      v_branch_id := null;
    end;
  end if;

  v_reason := nullif(current_setting('app.reason', true), '');

  insert into public.audit_log (
    actor_user_id, actor_kind, branch_id, table_name, row_id, action,
    old_data, new_data, reason
  )
  values (
    v_actor_user_id, v_actor_kind, v_branch_id, TG_TABLE_NAME, v_row_id,
    lower(TG_OP), v_old, v_new, v_reason
  );

  if TG_OP = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;
