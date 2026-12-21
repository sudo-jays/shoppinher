-- D-57 SQL assertion checks (run inside a rolled-back transaction):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/20261221000014_d57_cash.sql
--
-- Covers FR-FIN-01..06:
--   1. cash session open (one open per branch, owner/cashier only), expected cash;
--   2. quick expenses (cash drawer posts movement; non-cash does not; owner void
--      reverses cash movement and marks voided; immutability guards);
--   3. cash advances (four types, distinct counterparty, two-party
--      acknowledge/dispute, owner void with reversal entry + cash movement);
--   4. staff advance balance;
--   5. close session variance note rule, closed-session immutability and void
--      blocking after close.

begin;

do $$
declare
  v_branch uuid;
  v_owner uuid;
  v_cashier uuid;
  v_florist uuid;
  v_category uuid;
  v_account_cash uuid;
  v_account_gcash uuid;
  v_session public.cash_sessions%rowtype;
  v_expense public.expenses%rowtype;
  v_expense_cash uuid;
  v_expense_gcash uuid;
  v_advance public.cash_advances%rowtype;
  v_advance_florist uuid;
  v_repayment uuid;
  v_owner_withdrawal uuid;
  v_advance_cashier uuid;
  v_expected numeric(12,2);
  v_balance numeric(12,2);
  v_count integer;
  v_cash_method uuid;
  v_gcash_method uuid;
  v_order_id uuid;
  v_order_no text;
begin
  -- Eligible branch: active, assigned owner + cashier + florist, no open session.
  select b.id into v_branch
    from public.branches b
   where b.is_active
     and not exists (
       select 1 from public.cash_sessions cs
        where cs.branch_id = b.id and cs.status = 'open'
     )
     and exists (
       select 1 from public.staff_profiles sp
         join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'owner'
         join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = b.id
        where sp.is_active
     )
     and exists (
       select 1 from public.staff_profiles sp
         join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'cashier'
         join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = b.id
        where sp.is_active
     )
     and exists (
       select 1 from public.staff_profiles sp
         join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'florist'
         join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = b.id
        where sp.is_active
     )
   order by b.code
   limit 1;
  if v_branch is null then
    raise exception 'D57 TEST: no branch with owner, cashier and florist assigned';
  end if;

  select sp.user_id into v_owner
    from public.staff_profiles sp
    join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'owner'
    join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = v_branch
   where sp.is_active
   order by sp.created_at
   limit 1;
  select sp.user_id into v_cashier
    from public.staff_profiles sp
    join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'cashier'
    join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = v_branch
   where sp.is_active and sp.user_id <> v_owner
   order by sp.created_at
   limit 1;
  select sp.user_id into v_florist
    from public.staff_profiles sp
    join public.staff_roles sr on sr.user_id = sp.user_id and sr.role = 'florist'
    join public.staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = v_branch
   where sp.is_active and sp.user_id <> v_owner and sp.user_id <> v_cashier
   order by sp.created_at
   limit 1;
  if v_owner is null or v_cashier is null or v_florist is null then
    raise exception 'D57 TEST: missing owner/cashier/florist actors';
  end if;

  select ec.id into v_category
    from public.expense_categories ec
   where ec.is_active
   order by ec.sort_order
   limit 1;
  select ma.id into v_account_cash
    from public.money_accounts ma
   where ma.kind = 'cash_drawer' and ma.branch_id = v_branch;
  select ma.id into v_account_gcash
    from public.money_accounts ma
   where ma.kind = 'ewallet' and ma.name = 'GCash'
   limit 1;
  if v_category is null or v_account_cash is null or v_account_gcash is null then
    raise exception 'D57 TEST: missing seeded category/money accounts';
  end if;

  -- 1. Only owner/cashier can open; florist rejected.
  begin
    perform public.open_cash_session(v_branch, 100, v_florist);
    raise exception 'D57 TEST: florist was allowed to open a cash session';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  select * into v_session
    from public.open_cash_session(v_branch, 1000, v_cashier);
  if v_session.status <> 'open' or v_session.opening_cash <> 1000 then
    raise exception 'D57 TEST: session not opened as expected (%, %)',
      v_session.status, v_session.opening_cash;
  end if;

  -- 2. Duplicate open session rejected.
  begin
    perform public.open_cash_session(v_branch, 50, v_cashier);
    raise exception 'D57 TEST: second open session was allowed for the branch';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  -- 3. Cash-drawer expense posts a negative movement and links the session.
  select * into v_expense
    from public.record_expense(
      v_branch, v_category, 200, v_account_cash,
      (now() at time zone 'Asia/Manila')::date, 'D57 test lunch', null, v_cashier
    );
  if v_expense.cash_session_id is distinct from v_session.id or v_expense.amount <> 200 then
    raise exception 'D57 TEST: cash expense session/amount wrong';
  end if;
  v_expense_cash := v_expense.id;
  select count(*) into v_count from public.cash_movements
   where ref_type = 'expense' and ref_id = v_expense_cash
     and session_id = v_session.id and type = 'expense' and amount = -200;
  if v_count <> 1 then
    raise exception 'D57 TEST: expected 1 expense cash movement, got %', v_count;
  end if;

  -- 4. Non-cash expense does not touch the cash session.
  select * into v_expense
    from public.record_expense(
      v_branch, v_category, 150, v_account_gcash,
      (now() at time zone 'Asia/Manila')::date, 'D57 test gcash', null, v_cashier
    );
  if v_expense.cash_session_id is not null then
    raise exception 'D57 TEST: non-cash expense was linked to a cash session';
  end if;
  v_expense_gcash := v_expense.id;
  select count(*) into v_count from public.cash_movements
   where ref_type = 'expense' and ref_id = v_expense_gcash;
  if v_count <> 0 then
    raise exception 'D57 TEST: non-cash expense created a cash movement';
  end if;

  -- 5. Void expense: cashier rejected; owner allowed; non-cash has no movement.
  begin
    perform public.void_expense(v_expense_gcash, 'not allowed', v_cashier);
    raise exception 'D57 TEST: cashier was allowed to void an expense';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  select * into v_expense
    from public.void_expense(v_expense_gcash, 'wrong account', v_owner);
  if v_expense.voided_by_id is distinct from v_owner or v_expense.voided_at is null then
    raise exception 'D57 TEST: non-cash expense void was not recorded';
  end if;
  select count(*) into v_count from public.cash_movements
   where ref_type = 'expense_void' and ref_id = v_expense_gcash;
  if v_count <> 0 then
    raise exception 'D57 TEST: voiding non-cash expense created a cash movement';
  end if;

  -- Immutability guards on expenses.
  begin
    update public.expenses set note = 'tampered' where id = v_expense_cash;
    raise exception 'D57 TEST: expense update was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  begin
    delete from public.expenses where id = v_expense_cash;
    raise exception 'D57 TEST: expense delete was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  -- Expected after the 200 cash expense: 1000 - 200 = 800.
  select round(cs.opening_cash + coalesce(sum(cm.amount), 0), 2) into v_expected
    from public.cash_sessions cs
    left join public.cash_movements cm on cm.session_id = cs.id
   where cs.id = v_session.id
   group by cs.id, cs.opening_cash;
  if v_expected <> 800 then
    raise exception 'D57 TEST: expected cash 800 after expense, got %', v_expected;
  end if;

  -- 6. Staff advance (cashier records, florist counter-party) posts -300.
  begin
    perform public.record_cash_advance(
      'staff_advance', v_branch, 50, 'same party test', v_cashier, v_cashier
    );
    raise exception 'D57 TEST: same actor/counterparty advance was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  select * into v_advance
    from public.record_cash_advance(
      'staff_advance', v_branch, 300, 'D57 staff advance', v_florist, v_cashier
    );
  if v_advance.status <> 'recorded' or v_advance.entry_no not like 'CA-%' then
    raise exception 'D57 TEST: advance not recorded correctly (%, %)',
      v_advance.status, v_advance.entry_no;
  end if;
  v_advance_florist := v_advance.id;
  select count(*) into v_count from public.cash_movements
   where ref_type = 'cash_advance' and ref_id = v_advance_florist
     and session_id = v_session.id and type = 'staff_advance' and amount = -300;
  if v_count <> 1 then
    raise exception 'D57 TEST: staff advance cash movement missing';
  end if;

  -- 7. Two-party acknowledgement: wrong user rejected, counterparty allowed once.
  begin
    perform public.acknowledge_cash_advance(v_advance_florist, v_owner);
    raise exception 'D57 TEST: wrong user acknowledged an advance';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  select * into v_advance
    from public.acknowledge_cash_advance(v_advance_florist, v_florist);
  if v_advance.status <> 'acknowledged' or v_advance.acknowledged_at is null then
    raise exception 'D57 TEST: advance was not acknowledged';
  end if;
  begin
    perform public.acknowledge_cash_advance(v_advance_florist, v_florist);
    raise exception 'D57 TEST: second acknowledgement was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  -- 8. Staff advance repayment (+100), acknowledged; balance = 300 - 100 = 200.
  select * into v_advance
    from public.record_cash_advance(
      'staff_advance_repayment', v_branch, 100, 'D57 repayment', v_florist, v_cashier
    );
  v_repayment := v_advance.id;
  perform public.acknowledge_cash_advance(v_repayment, v_florist);

  select coalesce(sum(case
           when type = 'staff_advance' then amount
           when type = 'staff_advance_repayment' then -amount
           else 0
         end), 0)
    into v_balance
    from public.cash_advances
   where counterparty_user_id = v_florist
     and status <> 'voided'
     and reverses_id is null;
  if v_balance <> 200 then
    raise exception 'D57 TEST: florist advance balance expected 200, got %', v_balance;
  end if;

  -- 9. Owner withdrawal (-100), disputed by owner, voided by owner (+100 reversal).
  select * into v_advance
    from public.record_cash_advance(
      'owner_withdrawal', v_branch, 100, 'D57 owner cash', v_owner, v_cashier
    );
  v_owner_withdrawal := v_advance.id;
  select * into v_advance
    from public.dispute_cash_advance(v_owner_withdrawal, 'not my withdrawal', v_owner);
  if v_advance.status <> 'disputed' or v_advance.dispute_note <> 'not my withdrawal' then
    raise exception 'D57 TEST: dispute was not recorded';
  end if;
  begin
    perform public.void_cash_advance(v_owner_withdrawal, 'not allowed', v_cashier);
    raise exception 'D57 TEST: cashier was allowed to void an advance';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  select * into v_advance
    from public.void_cash_advance(v_owner_withdrawal, 'D57 entered twice', v_owner);
  if v_advance.status <> 'voided' or v_advance.voided_by is distinct from v_owner then
    raise exception 'D57 TEST: advance void was not recorded';
  end if;
  select count(*) into v_count from public.cash_movements
   where ref_type = 'cash_advance_void' and ref_id = v_owner_withdrawal
     and session_id = v_session.id and type = 'void' and amount = 100;
  if v_count <> 1 then
    raise exception 'D57 TEST: advance void reversal cash movement missing';
  end if;
  select count(*) into v_count from public.cash_advances
   where reverses_id = v_owner_withdrawal and status = 'voided';
  if v_count <> 1 then
    raise exception 'D57 TEST: advance reversal entry missing';
  end if;

  -- 10. Owner records staff advance for cashier (-50), voided (+50) -> balance 0.
  select * into v_advance
    from public.record_cash_advance(
      'staff_advance', v_branch, 50, 'D57 cashier advance', v_cashier, v_owner
    );
  v_advance_cashier := v_advance.id;
  perform public.acknowledge_cash_advance(v_advance_cashier, v_cashier);
  perform public.void_cash_advance(v_advance_cashier, 'D57 cancelled', v_owner);
  select coalesce(sum(case
           when type = 'staff_advance' then amount
           when type = 'staff_advance_repayment' then -amount
           else 0
         end), 0)
    into v_balance
    from public.cash_advances
   where counterparty_user_id = v_cashier
     and status <> 'voided'
     and reverses_id is null;
  if v_balance <> 0 then
    raise exception 'D57 TEST: cashier advance balance expected 0, got %', v_balance;
  end if;

  -- Expected movements: 1000 - 200 - 300 + 100 - 100 + 100 - 50 + 50 = 600.
  select round(cs.opening_cash + coalesce(sum(cm.amount), 0), 2) into v_expected
    from public.cash_sessions cs
    left join public.cash_movements cm on cm.session_id = cs.id
   where cs.id = v_session.id
   group by cs.id, cs.opening_cash;
  if v_expected <> 600 then
    raise exception 'D57 TEST: expected cash 600 before close, got %', v_expected;
  end if;

  -- Immutability guards on cash advances.
  begin
    update public.cash_advances set amount = 999 where id = v_advance_florist;
    raise exception 'D57 TEST: advance update was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  begin
    delete from public.cash_advances where id = v_advance_florist;
    raise exception 'D57 TEST: advance delete was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  -- 11. Close session with zero variance and no note.
  select * into v_session
    from public.close_cash_session(v_session.id, 600, null, v_cashier);
  if v_session.status <> 'closed' or v_session.expected_cash <> 600
     or v_session.counted_cash <> 600 or v_session.variance <> 0 then
    raise exception 'D57 TEST: session close result wrong (%, %, %, %)',
      v_session.status, v_session.expected_cash, v_session.counted_cash, v_session.variance;
  end if;

  -- 12. Closed session is immutable and blocks voiding its cash entries.
  begin
    update public.cash_sessions set variance_note = 'tampered' where id = v_session.id;
    raise exception 'D57 TEST: closed session update was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  begin
    perform public.void_expense(v_expense_cash, 'late void', v_owner);
    raise exception 'D57 TEST: cash expense in a closed session was voided';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  begin
    perform public.void_cash_advance(v_repayment, 'late void', v_owner);
    raise exception 'D57 TEST: advance in a closed session was voided';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  -- 13. No open session: cash expense/advance rejected; non-cash expense allowed.
  begin
    perform public.record_expense(
      v_branch, v_category, 10, v_account_cash,
      (now() at time zone 'Asia/Manila')::date, 'no session', null, v_cashier
    );
    raise exception 'D57 TEST: cash expense allowed without an open session';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  begin
    perform public.record_cash_advance(
      'staff_advance', v_branch, 10, 'no session', v_florist, v_cashier
    );
    raise exception 'D57 TEST: cash advance allowed without an open session';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;

  -- FR-POS-06: staff cash payments require an open session; e-wallet works.
  select id into v_cash_method from public.payment_methods where code = 'cash';
  select id into v_gcash_method from public.payment_methods where code = 'gcash';
  select public.next_code('SH', null, 'SH', 3) into v_order_no;
  insert into public.orders (
    order_no, branch_id, source, status, payment_status, fulfillment_type,
    fulfillment_date, subtotal, discount_total, delivery_fee, delivery_fee_status,
    other_charges, total, tracking_token, confirmed_at, created_by
  ) values (
    v_order_no, v_branch, 'walk_in', 'ready', 'unpaid', 'pickup',
    (now() at time zone 'Asia/Manila')::date, 100, 0, 0, 'set',
    0, 0, 'd57-test-token-' || v_order_no, now(), v_cashier
  ) returning id into v_order_id;
  insert into public.order_items (
    order_id, product_name_snap, variant_name_snap, sku_snap, qty,
    catalog_price, unit_price, line_total, unit_cost_snap, created_by
  ) values (
    v_order_id, 'D57 Test Item', 'Default', 'D57-TEST', 1,
    100, 100, 100, 0, v_cashier
  );
  perform public.recalc_order_totals(v_order_id);
  begin
    perform public.record_staff_payment(v_order_id, v_cash_method, 'payment', 10, null, v_cashier);
    raise exception 'D57 TEST: cash payment allowed without an open session';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  perform public.record_staff_payment(v_order_id, v_gcash_method, 'payment', 10, 'D57-REF', v_cashier);
  select count(*) into v_count from public.payments where order_id = v_order_id and status = 'verified';
  if v_count <> 1 then
    raise exception 'D57 TEST: expected 1 non-cash payment, got %', v_count;
  end if;

  -- 14. Variance requires a note before closing.
  select * into v_session from public.open_cash_session(v_branch, 100, v_owner);
  begin
    perform public.close_cash_session(v_session.id, 90, '   ', v_owner);
    raise exception 'D57 TEST: close with variance and blank note was allowed';
  exception when others then
    if sqlerrm like 'D57 TEST:%' then raise; end if;
  end;
  select * into v_session
    from public.close_cash_session(v_session.id, 90, 'short 10', v_owner);
  if v_session.variance <> -10 or v_session.expected_cash <> 100
     or v_session.variance_note <> 'short 10' then
    raise exception 'D57 TEST: variance close result wrong (%, %, %)',
      v_session.variance, v_session.expected_cash, v_session.variance_note;
  end if;

  raise notice 'D-57 CASH SQL CHECKS PASSED';
end
$$;

rollback;
