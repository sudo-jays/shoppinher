-- D-78 follow-up: zero-total quote_pending requests must show Unpaid, not Paid.
-- recalc_order_totals treats total=0 & paid=0 as 'paid'; quote-stage orders have
-- no price yet and must keep payment_status='unpaid'. Also normalize any
-- existing quote_pending orders created before this fix.

create or replace function public.recalc_order_totals(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_subtotal numeric(12,2);
  v_total numeric(12,2);
  v_paid numeric(12,2);
  v_refunds numeric(12,2);
  v_rider_due numeric(12,2);
  v_customer_paid numeric(12,2);
  v_status text;
  v_min numeric(12,2);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  select coalesce(sum(line_total), 0) into v_subtotal
    from public.order_items
   where order_id = p_order_id and voided_at is null;

  v_total := v_subtotal - v_order.discount_total
    + case when v_order.delivery_fee_status = 'set' then v_order.delivery_fee else 0 end
    + v_order.other_charges;
  if v_total < 0 then v_total := 0; end if;

  select coalesce(sum(case when kind = 'payment' then amount else 0 end), 0),
         coalesce(sum(case when kind = 'refund' then amount else 0 end), 0)
    into v_paid, v_refunds
    from public.payments
    where order_id = p_order_id and status = 'verified';

  v_paid := v_paid - v_refunds;
  v_rider_due := greatest(coalesce(v_order.rider_collect_due, 0), 0);
  v_customer_paid := v_paid + v_rider_due;

  if v_rider_due > 0 and v_customer_paid >= v_total then
    v_status := 'to_collect_from_rider';
  elsif v_total > 0 and v_customer_paid <= 0 then
    v_status := case when v_refunds > 0 then 'refunded' else 'unpaid' end;
  elsif v_customer_paid < v_total then
    v_status := 'partially_paid';
  elsif v_customer_paid = v_total then
    v_status := 'paid';
  else
    v_status := 'overpaid';
  end if;

  if v_order.status = 'quote_pending' then
    v_status := 'unpaid';
  end if;

  v_min := public.calculate_min_payment(v_total);

  update public.orders set
    subtotal = v_subtotal,
    total = v_total,
    amount_paid = v_paid,
    balance = v_total - v_customer_paid,
    rider_collect_due = v_rider_due,
    min_payment_required = v_min,
    payment_status = v_status
  where id = p_order_id
  returning * into v_order;

  update public.deliveries
     set cod_amount = greatest(v_order.balance, 0)
   where order_id = p_order_id
     and status in ('pending', 'assigned', 'out_for_delivery');

  return v_order;
end;
$$;

update public.orders
   set payment_status = 'unpaid'
 where status = 'quote_pending'
   and total = 0
   and payment_status = 'paid';
