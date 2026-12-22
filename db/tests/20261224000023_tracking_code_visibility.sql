-- D-73 tracking code visibility assertions (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261224000023_tracking_code_visibility.sql
--
-- Verifies order email payload exposes tracking_code and all order email
-- templates render the tracking code + tracker link.

begin;

do $$
declare
  v_branch uuid;
  v_customer uuid;
  v_order uuid;
  v_token text;
  v_payload jsonb;
  v_row record;
begin
  insert into public.branches (code, name, is_active, accepts_online_pickup)
  values ('D73T', 'D73 Test Branch', true, true)
  returning id into v_branch;

  insert into public.customers (full_name, mobile, email)
  values ('D73 Tracking Buyer', '09170000731', 'd73-tracking@test.local')
  returning id into v_customer;

  v_token := public.generate_tracking_token();

  insert into public.orders (
    order_no, branch_id, source, customer_id, status, payment_status,
    fulfillment_type, fulfillment_date, slot_id, subtotal, total, tracking_token
  ) values (
    public.next_code('SH', null, 'SH', 3), v_branch, 'website', v_customer,
    'awaiting_payment', 'unpaid', 'pickup',
    (now() at time zone 'Asia/Manila')::date,
    (select id from public.time_slots where is_active order by sort_order limit 1),
    0, 0, v_token
  ) returning id into v_order;

  v_payload := public.order_email_payload(v_order);
  if v_payload->>'tracking_code' is distinct from v_token then
    raise exception 'D73 TEST: order_email_payload tracking_code missing/wrong (%)',
      v_payload->>'tracking_code';
  end if;
  if v_payload->>'tracking_token' is distinct from v_token then
    raise exception 'D73 TEST: order_email_payload tracking_token missing/wrong (%)',
      v_payload->>'tracking_token';
  end if;

  for v_row in
    select key, body from public.email_templates where key <> 'otp' order by key
  loop
    if position('{{tracking_code}}' in v_row.body) = 0 then
      raise exception 'D73 TEST: email template % does not show tracking_code', v_row.key;
    end if;
    if position('{{tracking_url}}' in v_row.body) = 0 then
      raise exception 'D73 TEST: email template % does not show tracking_url', v_row.key;
    end if;
  end loop;

  if exists (
    select 1 from public.email_templates
     where key = 'otp' and position('{{tracking_code}}' in body) > 0
  ) then
    raise exception 'D73 TEST: OTP template should not contain tracking_code';
  end if;
end;
$$;

rollback;
