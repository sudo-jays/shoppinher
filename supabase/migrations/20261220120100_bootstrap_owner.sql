-- Designate the first Owner account. When this email signs up (or already exists),
-- it receives the Owner role and the MAIN branch. Runs only while no owner exists.
insert into public.settings (key, value)
values ('bootstrap_owner_email', '"jaysbunda@gmail.com"')
on conflict (key) do update set value = excluded.value;

-- If the account was created before this migration ran.
do $$
declare
  v_user record;
begin
  for v_user in
    select id, email, raw_user_meta_data from auth.users where lower(email) = 'jaysbunda@gmail.com'
  loop
    insert into public.staff_profiles (user_id, full_name)
    values (v_user.id, coalesce(nullif(v_user.raw_user_meta_data ->> 'full_name', ''), split_part(v_user.email, '@', 1)))
    on conflict (user_id) do nothing;
    perform public.bootstrap_owner_if_needed(v_user.id, v_user.email);
  end loop;
end;
$$;
