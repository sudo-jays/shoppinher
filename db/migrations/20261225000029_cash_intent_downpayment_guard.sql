-- D-81: block Cash on Pickup / Cash on Delivery preference while an
-- awaiting_payment order still needs its minimum downpayment verified.
-- The preference is only for the remaining balance after the downpayment is
-- verified (or after staff record an in-store downpayment). Enforced at DB
-- level so no server action/direct update can bypass the guard.

create or replace function public.orders_cash_intent_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_verified numeric(12,2);
begin
  if TG_OP = 'UPDATE' then
    if NEW.payment_intent is not distinct from OLD.payment_intent then
      return NEW;
    end if;
  end if;
  if NEW.payment_intent in ('cash_on_delivery', 'cash_on_pickup')
     and NEW.status = 'awaiting_payment'
     and NEW.min_payment_required > 0 then
    select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
      into v_verified
      from public.payments
     where order_id = NEW.id and status = 'verified';
    if v_verified < NEW.min_payment_required then
      raise exception 'Pay at least ₱% downpayment via QR first (or ask staff to record an in-store payment) before choosing cash on pickup/delivery',
        to_char(NEW.min_payment_required, 'FM999999990.00');
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_orders_cash_intent_guard on public.orders;
create trigger trg_orders_cash_intent_guard
  before insert or update of payment_intent on public.orders
  for each row execute function public.orders_cash_intent_guard();
