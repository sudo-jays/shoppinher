-- D-73: make the short customer tracking code a first-class value everywhere
-- (tracker, find-my-orders cards, staff order cards/view/quick view, receipt,
-- and every order email). Customers can track by code even when they only have
-- the printed message/receipt instead of the QR link.

-- 1. Include tracking_code in every order email payload (same value as the
--    short tracking token, normalized uppercase in JSON).
create or replace function public.order_email_payload(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_id', o.id,
    'order_no', o.order_no,
    'display_name', public.display_name(c.full_name),
    'customer_name', coalesce(c.full_name, ''),
    'tracking_token', o.tracking_token,
    'tracking_code', o.tracking_token,
    'branch_name', b.name,
    'total', to_char(o.total, 'FM999999990.00'),
    'amount_paid', to_char(o.amount_paid, 'FM999999990.00'),
    'balance', to_char(greatest(o.balance, 0), 'FM999999990.00'),
    'amount_due', to_char(greatest(o.balance, 0), 'FM999999990.00'),
    'fulfillment_type', o.fulfillment_type,
    'fulfillment_date', to_char(o.fulfillment_date, 'YYYY-MM-DD'),
    'slot_label', coalesce(ts.label, ''),
    'shelf_no', coalesce(o.shelf_no, ''),
    'status', o.status
  )
  from public.orders o
  left join public.customers c on c.id = o.customer_id
  left join public.branches b on b.id = o.branch_id
  left join public.time_slots ts on ts.id = o.slot_id
  where o.id = p_order_id;
$$;

-- 2. Add the tracking code (and tracker link where missing) to all existing
--    order email templates without overwriting template copy or OTP emails.
do $$
declare
  v_row record;
  v_body text;
begin
  for v_row in
    select key, body
      from public.email_templates
     where key <> 'otp'
       and position('{{tracking_code}}' in body) = 0
     order by key
       for update
  loop
    if position('{{tracking_url}}' in v_row.body) > 0 then
      v_body := replace(
        v_row.body,
        '{{tracking_url}}',
        E'Tracking code: {{tracking_code}}\n{{tracking_url}}'
      );
    else
      v_body := v_row.body || E'\n\nTracking code: {{tracking_code}}\nTrack your order:\n{{tracking_url}}';
    end if;
    update public.email_templates set body = v_body where key = v_row.key;
  end loop;
end;
$$;
