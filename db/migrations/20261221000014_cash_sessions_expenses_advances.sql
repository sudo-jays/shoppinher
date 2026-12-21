-- MVP-3 step 15 (D-57): cash drawer sessions, quick expenses, cash advances
-- and withdrawals (FR-FIN-01..06, DESIGN §7.11, §11.2, §13.2).
--
-- Builds on `cash_sessions` / `cash_movements` created in migration 0009:
--   * money_accounts (cash drawer per branch, GCash, Maribank, BDO, owner's
--     pocket) for expense "paid from" and future FR-FIN-08 balances/transfers;
--   * expense_categories (Appendix A.4 variable categories seeded here; fixed
--     categories/recurring costs stay Phase 4 FR-FIN-07);
--   * expenses (immutable; corrections by owner Void + reversing cash movement);
--   * cash_advances (immutable; two-party acknowledge/dispute; owner void with
--     reversal entry + reversing cash movement);
--   * atomic SQL functions open_cash_session, close_cash_session,
--     record_expense, void_expense, record_cash_advance,
--     acknowledge_cash_advance, dispute_cash_advance, void_cash_advance.

-- ---------------------------------------------------------------------------
-- Money accounts (FR-FIN-02 paid-from; minimal master for FR-FIN-08 later)
-- ---------------------------------------------------------------------------

create table public.money_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('cash_drawer', 'ewallet', 'bank', 'owner')),
  branch_id uuid references public.branches(id) on delete restrict,
  payment_method_id uuid references public.payment_methods(id) on delete set null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  check (kind <> 'cash_drawer' or branch_id is not null),
  check (kind = 'cash_drawer' or branch_id is null)
);

create unique index money_accounts_cash_drawer_branch_idx
  on public.money_accounts (branch_id)
  where kind = 'cash_drawer';
create unique index money_accounts_name_lower_key
  on public.money_accounts (lower(name));
create index money_accounts_sort_idx on public.money_accounts (sort_order, name);

-- ---------------------------------------------------------------------------
-- Expense categories
-- ---------------------------------------------------------------------------

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  kind text not null default 'variable' check (kind in ('variable', 'fixed')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null
);

create unique index expense_categories_name_lower_key
  on public.expense_categories (lower(name));
create index expense_categories_sort_idx on public.expense_categories (kind, sort_order, name);

-- ---------------------------------------------------------------------------
-- Expenses (immutable; corrected by owner Void + reversing cash movement)
-- ---------------------------------------------------------------------------

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  category_id uuid not null references public.expense_categories(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  incurred_on date not null default ((now() at time zone 'Asia/Manila')::date),
  paid_from_account_id uuid not null references public.money_accounts(id) on delete restrict,
  note text,
  receipt_path text,
  cash_session_id uuid references public.cash_sessions(id) on delete set null,
  voided_by_id uuid references public.staff_profiles(user_id) on delete set null,
  void_reason text,
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  check (voided_by_id is null or voided_at is not null)
);

create index expenses_branch_incurred_idx on public.expenses (branch_id, incurred_on desc, created_at desc);
create index expenses_cash_session_idx on public.expenses (cash_session_id);

-- ---------------------------------------------------------------------------
-- Cash advances & withdrawals (FR-FIN-03..06)
-- ---------------------------------------------------------------------------

create table public.cash_advances (
  id uuid primary key default gen_random_uuid(),
  entry_no text not null unique check (btrim(entry_no) <> ''),
  type text not null check (type in (
    'owner_withdrawal', 'owner_cash_in', 'staff_advance', 'staff_advance_repayment'
  )),
  branch_id uuid not null references public.branches(id) on delete restrict,
  cash_session_id uuid references public.cash_sessions(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  purpose text not null check (btrim(purpose) <> ''),
  counterparty_user_id uuid not null references public.staff_profiles(user_id) on delete restrict,
  recorded_by uuid not null references public.staff_profiles(user_id) on delete restrict,
  status text not null default 'recorded' check (status in ('recorded', 'acknowledged', 'disputed', 'voided')),
  acknowledged_at timestamptz,
  dispute_note text,
  voided_by uuid references public.staff_profiles(user_id) on delete set null,
  void_reason text,
  voided_at timestamptz,
  reverses_id uuid references public.cash_advances(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.staff_profiles(user_id) on delete set null,
  check (voided_by is null or voided_at is not null)
);

create index cash_advances_branch_created_idx on public.cash_advances (branch_id, created_at desc);
create index cash_advances_counterparty_idx on public.cash_advances (counterparty_user_id, created_at desc);
create index cash_advances_status_idx on public.cash_advances (status);
create unique index cash_advances_reverses_unique
  on public.cash_advances (reverses_id)
  where reverses_id is not null;

-- ---------------------------------------------------------------------------
-- Helpers: role/branch authorization and mutation guards
-- ---------------------------------------------------------------------------

create or replace function public.staff_has_branch_role(
  p_user uuid,
  p_branch uuid,
  p_roles text[]
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.staff_profiles sp
      join public.staff_roles sr on sr.user_id = sp.user_id
      join public.staff_branches sb on sb.user_id = sp.user_id
     where sp.user_id = p_user
       and sp.is_active
       and sb.branch_id = p_branch
       and sr.role = any(p_roles)
  );
$$;

create or replace function public.guard_cash_session_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Cash sessions cannot be deleted';
  end if;
  if OLD.status = 'closed' then
    raise exception 'Closed cash sessions cannot be modified';
  end if;
  if NEW.branch_id is distinct from OLD.branch_id
     or NEW.opened_at is distinct from OLD.opened_at
     or NEW.opened_by is distinct from OLD.opened_by
     or NEW.opening_cash is distinct from OLD.opening_cash
     or NEW.created_by is distinct from OLD.created_by
     or NEW.created_at is distinct from OLD.created_at then
    raise exception 'Cash session opening details cannot be changed';
  end if;
  if current_setting('app.allow_cash_session_close', true) is distinct from 'on' then
    raise exception 'Cash sessions can only be closed through close_cash_session';
  end if;
  return NEW;
end;
$$;

create or replace function public.guard_expense_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Expenses cannot be deleted; void instead';
  end if;
  if OLD.voided_by_id is not null then
    raise exception 'This expense is already voided';
  end if;
  if NEW.branch_id is distinct from OLD.branch_id
     or NEW.category_id is distinct from OLD.category_id
     or NEW.amount is distinct from OLD.amount
     or NEW.incurred_on is distinct from OLD.incurred_on
     or NEW.paid_from_account_id is distinct from OLD.paid_from_account_id
     or NEW.note is distinct from OLD.note
     or NEW.receipt_path is distinct from OLD.receipt_path
     or NEW.cash_session_id is distinct from OLD.cash_session_id
     or NEW.created_by is distinct from OLD.created_by
     or NEW.created_at is distinct from OLD.created_at then
    raise exception 'Expenses are immutable; void the entry instead';
  end if;
  if current_setting('app.allow_expense_void', true) is distinct from 'on' then
    raise exception 'Expenses are immutable; void the entry instead';
  end if;
  return NEW;
end;
$$;

create or replace function public.guard_cash_advance_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'Cash advances cannot be deleted; void instead';
  end if;
  if OLD.status = 'voided' then
    raise exception 'Voided cash advances cannot be modified';
  end if;
  if NEW.entry_no is distinct from OLD.entry_no
     or NEW.type is distinct from OLD.type
     or NEW.branch_id is distinct from OLD.branch_id
     or NEW.cash_session_id is distinct from OLD.cash_session_id
     or NEW.amount is distinct from OLD.amount
     or NEW.purpose is distinct from OLD.purpose
     or NEW.counterparty_user_id is distinct from OLD.counterparty_user_id
     or NEW.recorded_by is distinct from OLD.recorded_by
     or NEW.reverses_id is distinct from OLD.reverses_id
     or NEW.created_by is distinct from OLD.created_by
     or NEW.created_at is distinct from OLD.created_at then
    raise exception 'Cash advances are immutable; acknowledge, dispute or void instead';
  end if;
  if current_setting('app.allow_cash_advance_update', true) is distinct from 'on' then
    raise exception 'Cash advances are immutable; acknowledge, dispute or void instead';
  end if;
  return NEW;
end;
$$;

create or replace function public.seed_branch_cash_account()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_method uuid;
begin
  select id into v_method from public.payment_methods where code = 'cash' limit 1;
  insert into public.money_accounts (name, kind, branch_id, payment_method_id, sort_order)
  values ('Cash drawer — ' || NEW.code, 'cash_drawer', NEW.id, v_method, 1)
  on conflict do nothing;
  return NEW;
end;
$$;

-- ---------------------------------------------------------------------------
-- FR-FIN-01: open / close cash sessions
-- ---------------------------------------------------------------------------

create or replace function public.open_cash_session(
  p_branch_id uuid,
  p_opening_cash numeric,
  p_actor uuid
) returns public.cash_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_opening numeric(12,2);
begin
  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Branch not found or inactive';
  end if;
  if not public.staff_has_branch_role(p_actor, p_branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier assigned to this branch can open the cash drawer';
  end if;
  if p_opening_cash is null then
    raise exception 'Enter the opening cash count';
  end if;
  if p_opening_cash < 0 then
    raise exception 'Opening cash cannot be negative';
  end if;
  v_opening := round(p_opening_cash, 2);

  if exists (
    select 1 from public.cash_sessions
     where branch_id = p_branch_id and status = 'open'
  ) then
    raise exception 'A cash session is already open for this branch';
  end if;

  insert into public.cash_sessions (
    branch_id, status, opened_at, opened_by, opening_cash, created_by
  ) values (
    p_branch_id, 'open', now(), p_actor, v_opening, p_actor
  )
  returning * into v_session;

  return v_session;
end;
$$;

create or replace function public.close_cash_session(
  p_session_id uuid,
  p_counted_cash numeric,
  p_variance_note text,
  p_actor uuid
) returns public.cash_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_counted numeric(12,2);
  v_expected numeric(12,2);
  v_variance numeric(12,2);
  v_note text := nullif(btrim(coalesce(p_variance_note, '')), '');
begin
  select * into v_session from public.cash_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Cash session not found';
  end if;
  if not public.staff_has_branch_role(p_actor, v_session.branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier assigned to this branch can close the cash drawer';
  end if;
  if v_session.status <> 'open' then
    raise exception 'This cash session is already closed';
  end if;
  if p_counted_cash is null then
    raise exception 'Enter the counted cash in the drawer';
  end if;
  if p_counted_cash < 0 then
    raise exception 'Counted cash cannot be negative';
  end if;

  v_counted := round(p_counted_cash, 2);
  select round(
           coalesce(v_session.opening_cash, 0) + coalesce(sum(amount), 0),
           2
         )
    into v_expected
    from public.cash_movements
   where session_id = p_session_id;
  v_variance := round(v_counted - v_expected, 2);

  if v_variance <> 0 and v_note is null then
    raise exception 'Enter a note explaining the cash variance';
  end if;

  perform set_config('app.allow_cash_session_close', 'on', true);
  update public.cash_sessions set
    status = 'closed',
    closed_at = now(),
    closed_by = p_actor,
    counted_cash = v_counted,
    expected_cash = v_expected,
    variance = v_variance,
    variance_note = v_note
  where id = p_session_id
  returning * into v_session;
  perform set_config('app.allow_cash_session_close', 'off', true);

  return v_session;
end;
$$;

-- ---------------------------------------------------------------------------
-- FR-FIN-02: quick expenses
-- ---------------------------------------------------------------------------

create or replace function public.record_expense(
  p_branch_id uuid,
  p_category_id uuid,
  p_amount numeric,
  p_paid_from_account_id uuid,
  p_incurred_on date,
  p_note text,
  p_receipt_path text,
  p_actor uuid
) returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_expense public.expenses%rowtype;
  v_account public.money_accounts%rowtype;
  v_amount numeric(12,2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_receipt text := nullif(btrim(coalesce(p_receipt_path, '')), '');
  v_incurred_on date;
  v_session_id uuid;
begin
  if not public.staff_has_branch_role(p_actor, p_branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier assigned to this branch can record expenses';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an expense amount greater than 0';
  end if;
  v_amount := round(p_amount, 2);

  if not exists (
    select 1 from public.expense_categories
     where id = p_category_id and is_active
  ) then
    raise exception 'Choose an active expense category';
  end if;

  select * into v_account
    from public.money_accounts
   where id = p_paid_from_account_id and is_active;
  if not found then
    raise exception 'Choose an active paid-from account';
  end if;
  if v_account.kind = 'cash_drawer' and v_account.branch_id is distinct from p_branch_id then
    raise exception 'That cash drawer belongs to another branch';
  end if;

  if v_account.kind = 'cash_drawer' then
    select cs.id into v_session_id
      from public.cash_sessions cs
     where cs.branch_id = p_branch_id and cs.status = 'open'
     order by cs.opened_at desc
     limit 1;
    if v_session_id is null then
      raise exception 'Open the cash drawer before recording a cash-drawer expense';
    end if;
  end if;

  v_incurred_on := coalesce(p_incurred_on, (now() at time zone 'Asia/Manila')::date);

  insert into public.expenses (
    branch_id, category_id, amount, incurred_on, paid_from_account_id,
    note, receipt_path, cash_session_id, created_by
  ) values (
    p_branch_id, p_category_id, v_amount, v_incurred_on, p_paid_from_account_id,
    v_note, v_receipt, v_session_id, p_actor
  )
  returning * into v_expense;

  if v_session_id is not null then
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_session_id, 'expense', -v_amount, 'expense', v_expense.id, p_actor
    );
  end if;

  return v_expense;
end;
$$;

create or replace function public.void_expense(
  p_expense_id uuid,
  p_reason text,
  p_actor uuid
) returns public.expenses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_expense public.expenses%rowtype;
  v_session public.cash_sessions%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_expense from public.expenses where id = p_expense_id for update;
  if not found then
    raise exception 'Expense not found';
  end if;
  if not public.staff_has_branch_role(p_actor, v_expense.branch_id, array['owner']) then
    raise exception 'Only an owner can void cash entries';
  end if;
  if v_reason is null then
    raise exception 'Enter a reason for voiding this expense';
  end if;
  if v_expense.voided_by_id is not null then
    raise exception 'This expense is already voided';
  end if;

  if v_expense.cash_session_id is not null then
    select * into v_session
      from public.cash_sessions
     where id = v_expense.cash_session_id
     for update;
    if v_session.status <> 'open' then
      raise exception 'This cash session is already closed; cash expenses in a closed session cannot be voided';
    end if;
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_expense.cash_session_id, 'void', v_expense.amount, 'expense_void', v_expense.id, p_actor
    );
  end if;

  perform set_config('app.allow_expense_void', 'on', true);
  update public.expenses set
    voided_by_id = p_actor,
    void_reason = v_reason,
    voided_at = now()
  where id = p_expense_id
  returning * into v_expense;
  perform set_config('app.allow_expense_void', 'off', true);

  return v_expense;
end;
$$;

-- ---------------------------------------------------------------------------
-- FR-FIN-03..05: cash advances & withdrawals
-- ---------------------------------------------------------------------------

create or replace function public.record_cash_advance(
  p_type text,
  p_branch_id uuid,
  p_amount numeric,
  p_purpose text,
  p_counterparty_user_id uuid,
  p_actor uuid
) returns public.cash_advances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_advance public.cash_advances%rowtype;
  v_amount numeric(12,2);
  v_purpose text := nullif(btrim(coalesce(p_purpose, '')), '');
  v_entry_no text;
  v_session_id uuid;
  v_move_amount numeric(12,2);
begin
  if p_type not in ('owner_withdrawal', 'owner_cash_in', 'staff_advance', 'staff_advance_repayment') then
    raise exception 'Invalid cash advance type';
  end if;
  if not public.staff_has_branch_role(p_actor, p_branch_id, array['owner', 'cashier']) then
    raise exception 'Only an owner or cashier assigned to this branch can record cash advances';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount greater than 0';
  end if;
  v_amount := round(p_amount, 2);
  if v_purpose is null then
    raise exception 'Enter the purpose of this cash entry';
  end if;
  if p_counterparty_user_id is null then
    raise exception 'Choose the counter-party who receives or gives the cash';
  end if;
  if p_counterparty_user_id = p_actor then
    raise exception 'The counter-party must be a different staff member';
  end if;

  if p_type in ('owner_withdrawal', 'owner_cash_in') then
    if not public.staff_has_branch_role(p_counterparty_user_id, p_branch_id, array['owner']) then
      raise exception 'The counter-party for an owner cash entry must be an owner assigned to this branch';
    end if;
  else
    if not public.staff_has_branch_role(
      p_counterparty_user_id, p_branch_id, array['owner', 'cashier', 'florist']
    ) then
      raise exception 'The counter-party must be an active staff member assigned to this branch';
    end if;
  end if;

  select cs.id into v_session_id
    from public.cash_sessions cs
   where cs.branch_id = p_branch_id and cs.status = 'open'
   order by cs.opened_at desc
   limit 1;
  if v_session_id is null then
    raise exception 'Open the cash drawer before recording cash advances or withdrawals';
  end if;

  select public.next_code('CA', null, 'CA', 3) into v_entry_no;

  insert into public.cash_advances (
    entry_no, type, branch_id, cash_session_id, amount, purpose,
    counterparty_user_id, recorded_by, status, created_by
  ) values (
    v_entry_no, p_type, p_branch_id, v_session_id, v_amount, v_purpose,
    p_counterparty_user_id, p_actor, 'recorded', p_actor
  )
  returning * into v_advance;

  v_move_amount := case
    when p_type in ('owner_withdrawal', 'staff_advance') then -v_amount
    else v_amount
  end;
  insert into public.cash_movements (
    session_id, type, amount, ref_type, ref_id, created_by
  ) values (
    v_session_id, p_type, v_move_amount, 'cash_advance', v_advance.id, p_actor
  );

  return v_advance;
end;
$$;

create or replace function public.acknowledge_cash_advance(
  p_advance_id uuid,
  p_actor uuid
) returns public.cash_advances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_advance public.cash_advances%rowtype;
begin
  select * into v_advance from public.cash_advances where id = p_advance_id for update;
  if not found then
    raise exception 'Cash advance not found';
  end if;
  if v_advance.counterparty_user_id is distinct from p_actor then
    raise exception 'Only the counter-party can acknowledge this entry';
  end if;
  if v_advance.reverses_id is not null or v_advance.status = 'voided' then
    raise exception 'This entry was voided and can no longer be acknowledged';
  end if;
  if v_advance.status = 'acknowledged' then
    raise exception 'This entry is already acknowledged';
  end if;
  if v_advance.status = 'disputed' then
    raise exception 'This entry was disputed; ask an owner to review or void it';
  end if;

  perform set_config('app.allow_cash_advance_update', 'on', true);
  update public.cash_advances set
    status = 'acknowledged',
    acknowledged_at = now()
  where id = p_advance_id
  returning * into v_advance;
  perform set_config('app.allow_cash_advance_update', 'off', true);

  return v_advance;
end;
$$;

create or replace function public.dispute_cash_advance(
  p_advance_id uuid,
  p_note text,
  p_actor uuid
) returns public.cash_advances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_advance public.cash_advances%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_advance from public.cash_advances where id = p_advance_id for update;
  if not found then
    raise exception 'Cash advance not found';
  end if;
  if v_advance.counterparty_user_id is distinct from p_actor then
    raise exception 'Only the counter-party can dispute this entry';
  end if;
  if v_advance.reverses_id is not null or v_advance.status = 'voided' then
    raise exception 'This entry was voided and can no longer be disputed';
  end if;
  if v_advance.status = 'acknowledged' then
    raise exception 'This entry is already acknowledged';
  end if;
  if v_advance.status = 'disputed' then
    raise exception 'This entry is already disputed';
  end if;
  if v_note is null then
    raise exception 'Enter a note explaining the dispute';
  end if;

  perform set_config('app.allow_cash_advance_update', 'on', true);
  update public.cash_advances set
    status = 'disputed',
    dispute_note = v_note
  where id = p_advance_id
  returning * into v_advance;
  perform set_config('app.allow_cash_advance_update', 'off', true);

  return v_advance;
end;
$$;

create or replace function public.void_cash_advance(
  p_advance_id uuid,
  p_reason text,
  p_actor uuid
) returns public.cash_advances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_advance public.cash_advances%rowtype;
  v_session public.cash_sessions%rowtype;
  v_movement public.cash_movements%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_reversal_no text;
begin
  select * into v_advance from public.cash_advances where id = p_advance_id for update;
  if not found then
    raise exception 'Cash advance not found';
  end if;
  if not public.staff_has_branch_role(p_actor, v_advance.branch_id, array['owner']) then
    raise exception 'Only an owner can void cash entries';
  end if;
  if v_reason is null then
    raise exception 'Enter a reason for voiding this entry';
  end if;
  if v_advance.reverses_id is not null then
    raise exception 'A reversal entry cannot be voided';
  end if;
  if v_advance.status = 'voided' then
    raise exception 'This entry is already voided';
  end if;

  if v_advance.cash_session_id is not null then
    select * into v_session
      from public.cash_sessions
     where id = v_advance.cash_session_id
     for update;
    if v_session.status <> 'open' then
      raise exception 'This cash session is already closed; cash entries in a closed session cannot be voided';
    end if;
  end if;

  perform set_config('app.allow_cash_advance_update', 'on', true);
  update public.cash_advances set
    status = 'voided',
    voided_by = p_actor,
    void_reason = v_reason,
    voided_at = now()
  where id = p_advance_id
  returning * into v_advance;
  perform set_config('app.allow_cash_advance_update', 'off', true);

  select * into v_movement
    from public.cash_movements
   where ref_type = 'cash_advance' and ref_id = p_advance_id
   order by created_at
   limit 1;
  if found then
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_movement.session_id, 'void', -v_movement.amount, 'cash_advance_void', p_advance_id, p_actor
    );
  end if;

  select public.next_code('CA', null, 'CA', 3) into v_reversal_no;
  insert into public.cash_advances (
    entry_no, type, branch_id, cash_session_id, amount, purpose,
    counterparty_user_id, recorded_by, status, voided_by, void_reason,
    voided_at, reverses_id, created_by
  ) values (
    v_reversal_no, v_advance.type, v_advance.branch_id, v_advance.cash_session_id,
    v_advance.amount, 'Reversal of ' || v_advance.entry_no || ': ' || v_reason,
    v_advance.counterparty_user_id, p_actor, 'voided', p_actor, v_reason,
    now(), v_advance.id, p_actor
  );

  return v_advance;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger trg_money_accounts_updated_at before update on public.money_accounts
  for each row execute function public.set_updated_at();
create trigger trg_money_accounts_audit after insert or update or delete on public.money_accounts
  for each row execute function public.audit_trigger('id');

create trigger trg_expense_categories_updated_at before update on public.expense_categories
  for each row execute function public.set_updated_at();
create trigger trg_expense_categories_audit after insert or update or delete on public.expense_categories
  for each row execute function public.audit_trigger('id');

create trigger trg_expenses_updated_at before update on public.expenses
  for each row execute function public.set_updated_at();
create trigger trg_expenses_guard
  before update or delete on public.expenses
  for each row execute function public.guard_expense_mutation();
create trigger trg_expenses_audit after insert or update on public.expenses
  for each row execute function public.audit_trigger('id');

create trigger trg_cash_advances_updated_at before update on public.cash_advances
  for each row execute function public.set_updated_at();
create trigger trg_cash_advances_guard
  before update or delete on public.cash_advances
  for each row execute function public.guard_cash_advance_mutation();
create trigger trg_cash_advances_audit after insert or update on public.cash_advances
  for each row execute function public.audit_trigger('id');

create trigger trg_cash_sessions_guard
  before update or delete on public.cash_sessions
  for each row execute function public.guard_cash_session_mutation();

create trigger trg_branches_cash_account
  after insert on public.branches
  for each row execute function public.seed_branch_cash_account();

-- ---------------------------------------------------------------------------
-- Seeds: money accounts for existing branches + global accounts, expense
-- categories from Appendix A.4 (variable). Fixed categories/costs stay Phase 4.
-- ---------------------------------------------------------------------------

insert into public.money_accounts (name, kind, branch_id, payment_method_id, sort_order)
select ('Cash drawer — ' || b.code), 'cash_drawer', b.id, pm.id, 1
from public.branches b
left join public.payment_methods pm on pm.code = 'cash'
where not exists (
  select 1 from public.money_accounts ma
   where ma.kind = 'cash_drawer' and ma.branch_id = b.id
);

insert into public.money_accounts (name, kind, branch_id, payment_method_id, sort_order)
select v.name, v.kind, null, pm.id, v.sort_order
from (
  values
    ('GCash', 'ewallet', 'gcash', 2),
    ('Maribank', 'ewallet', 'maribank', 3),
    ('BDO', 'bank', 'bdo', 4)
) as v(name, kind, method_code, sort_order)
left join public.payment_methods pm on pm.code = v.method_code
where not exists (
  select 1 from public.money_accounts ma where lower(ma.name) = lower(v.name)
);

insert into public.money_accounts (name, kind, branch_id, payment_method_id, sort_order)
values ('Owner''s pocket', 'owner', null, null, 5)
on conflict do nothing;

insert into public.expense_categories (name, kind, sort_order)
select v.name, 'variable', v.sort_order
from (
  values
    ('Meals (Lunch/Snacks)', 1),
    ('Flowers (walk-in/misc)', 2),
    ('Fare/Delivery', 3),
    ('Rider Fees', 4),
    ('Parcel/Shipping', 5),
    ('Drinking Water', 6),
    ('Misc. Supplies', 7),
    ('Marketing/Ads', 8),
    ('Other', 9)
) as v(name, sort_order)
where not exists (
  select 1 from public.expense_categories ec where lower(ec.name) = lower(v.name)
);

-- ---------------------------------------------------------------------------
-- FR-POS-06: cash payments require an open cash session in the order's branch.
-- Replaces the D-53/D-54 definition (same body) with the open-session guard so
-- every cash payment/refund lands in a session's expected cash.
-- ---------------------------------------------------------------------------

create or replace function public.record_staff_payment(
  p_order_id uuid,
  p_method_id uuid,
  p_kind text,
  p_amount numeric,
  p_reference_no text,
  p_actor uuid
) returns public.payments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_method public.payment_methods%rowtype;
  v_payment public.payments%rowtype;
  v_payment_no text;
  v_session_id uuid;
  v_net_paid numeric(12,2);
  v_amount numeric(12,2);
  v_reference_no text := nullif(btrim(coalesce(p_reference_no, '')), '');
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if p_kind not in ('payment', 'refund') then
    raise exception 'Invalid payment kind';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount greater than 0';
  end if;
  if p_kind = 'payment' and v_order.status in ('cancelled', 'expired') then
    raise exception 'Closed orders cannot accept payments';
  end if;

  select * into v_method
    from public.payment_methods
   where id = p_method_id and is_active;
  if not found then
    raise exception 'Payment method is not available';
  end if;

  v_amount := round(p_amount, 2);
  if p_kind = 'payment'
     and coalesce(v_order.rider_collect_due, 0) > 0
     and v_amount > greatest(v_order.balance, 0) + 0.001 then
    raise exception 'This order has ₱% collected by a rider waiting for remittance — only the remaining customer balance (₱%) can be recorded here',
      to_char(v_order.rider_collect_due, 'FM999999990.00'),
      to_char(greatest(v_order.balance, 0), 'FM999999990.00');
  end if;

  if p_kind = 'refund' then
    select coalesce(sum(case when kind = 'payment' then amount when kind = 'refund' then -amount end), 0)
      into v_net_paid
      from public.payments
     where order_id = p_order_id and status = 'verified';
    if v_amount > v_net_paid then
      raise exception 'Refund cannot exceed net verified payments';
    end if;
  end if;

  if v_method.code = 'cash' then
    select cs.id into v_session_id
      from public.cash_sessions cs
     where cs.branch_id = v_order.branch_id and cs.status = 'open'
     order by cs.opened_at desc
     limit 1;
    if v_session_id is null then
      raise exception 'Open the cash drawer for this branch before recording a cash payment';
    end if;
  end if;

  select public.next_code('PY', null, 'PY', 4) into v_payment_no;

  insert into public.payments (
    payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
    paid_at, status, submitted_by_kind, submitted_by_user_id, verified_by,
    verified_at, cash_session_id, created_by
  ) values (
    v_payment_no, p_order_id, v_order.branch_id, p_method_id, p_kind, v_amount,
    v_reference_no, now(), 'verified', 'staff', p_actor, p_actor, now(),
    v_session_id, p_actor
  )
  returning * into v_payment;

  if v_method.code = 'cash' and v_session_id is not null then
    insert into public.cash_movements (
      session_id, type, amount, ref_type, ref_id, created_by
    ) values (
      v_session_id,
      case when p_kind = 'refund' then 'refund' else 'sale' end,
      case when p_kind = 'refund' then -v_amount else v_amount end,
      'payment',
      v_payment.id,
      p_actor
    );
  end if;

  perform public.recalc_order_totals(p_order_id);

  insert into public.order_events (
    order_id, type, to_value, note, actor_kind, actor_user_id
  ) values (
    p_order_id,
    'payment_recorded',
    p_kind,
    v_payment_no || ' · ' || p_kind || ' ₱' || to_char(v_amount, 'FM999999990.00') ||
      case when v_method.code = 'cash' then ' · cash' else ' · ' || v_method.name end,
    'staff',
    p_actor
  );

  return v_payment;
end;
$$;
