import "server-only";

import type { AuthBranch, AuthStaff } from "@/lib/auth/session";
import { query } from "@/lib/db/server";

export interface CashSessionView {
  id: string;
  branch_id: string;
  status: "open" | "closed";
  opened_at: string;
  opened_by_name: string | null;
  opening_cash: string;
  closed_at: string | null;
  closed_by_name: string | null;
  counted_cash: string | null;
  expected_cash: string | null;
  variance: string | null;
  variance_note: string | null;
}

export interface CashMovementView {
  id: string;
  type: string;
  amount: string;
  ref_type: string | null;
  ref_id: string | null;
  created_at: string;
  created_by_name: string | null;
  payment_no: string | null;
  payout_no: string | null;
  expense_note: string | null;
  expense_category: string | null;
  advance_entry_no: string | null;
  advance_purpose: string | null;
}

export interface ExpenseCategoryOption {
  id: string;
  name: string;
  kind: string;
}

export interface MoneyAccountOption {
  id: string;
  name: string;
  kind: string;
  branch_id: string | null;
}

export interface ExpenseRow {
  id: string;
  category_name: string;
  amount: string;
  incurred_on: string;
  account_name: string;
  account_kind: string;
  note: string | null;
  receipt_path: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
  voided_at: string | null;
  created_by_name: string | null;
  created_at: string;
  cash_session_id: string | null;
}

export interface CashAdvanceRow {
  id: string;
  entry_no: string;
  type: string;
  amount: string;
  purpose: string;
  counterparty_name: string;
  counterparty_user_id: string;
  recorded_by_name: string | null;
  status: string;
  acknowledged_at: string | null;
  dispute_note: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
  voided_at: string | null;
  reverses_id: string | null;
  reverses_entry_no: string | null;
  created_at: string;
  branch_id: string;
  branch_code: string;
  cash_session_id: string | null;
}

export interface StaffBranchOption {
  user_id: string;
  full_name: string;
  email: string;
  roles: string[];
  is_owner: boolean;
}

export interface StaffBalanceRow {
  user_id: string;
  full_name: string;
  roles: string[];
  balance: string;
}

export interface ClosedSessionRow {
  id: string;
  opened_at: string;
  opened_by_name: string | null;
  opening_cash: string;
  closed_at: string | null;
  closed_by_name: string | null;
  expected_cash: string | null;
  counted_cash: string | null;
  variance: string | null;
  variance_note: string | null;
  movement_count: number;
}

export interface CashHubSession {
  id: string;
  opened_at: string;
  opened_by_name: string | null;
  opening_cash: string;
  expected_cash: string;
}

export interface CashHubData {
  openSession: CashHubSession | null;
  lastClosedSession: { closed_at: string | null; counted_cash: string | null } | null;
  pendingCount: number;
  myBalance: number;
  ownerOverdueCount: number;
}

export interface DrawerData {
  openSession: CashSessionView | null;
  lastClosedSession: CashSessionView | null;
  movements: CashMovementView[];
}

export interface ExpensePageData {
  openSessionId: string | null;
  categories: ExpenseCategoryOption[];
  accounts: MoneyAccountOption[];
  expenses: ExpenseRow[];
  today: string;
}

export interface AdvancePageData {
  openSession: { id: string; opened_at: string; opened_by_name: string | null } | null;
  branchStaff: StaffBranchOption[];
  advances: CashAdvanceRow[];
}

export interface MyAdvancesData {
  myAdvances: CashAdvanceRow[];
  myBalance: number;
}

export interface HistoryData {
  closedSessions: ClosedSessionRow[];
  staffBalances: StaffBalanceRow[];
}

export interface CashSessionReportData {
  session: CashSessionView;
  movements: CashMovementView[];
}

const SESSION_SELECT = `
  cs.id, cs.branch_id, cs.status, cs.opened_at, cs.opening_cash,
  op.full_name as opened_by_name, cs.closed_at, cl.full_name as closed_by_name,
  cs.counted_cash, cs.expected_cash, cs.variance, cs.variance_note
`;

const ADVANCE_SELECT = `
  ca.id, ca.entry_no, ca.type, ca.amount, ca.purpose,
  cp.full_name as counterparty_name, ca.counterparty_user_id,
  rb.full_name as recorded_by_name, ca.status, ca.acknowledged_at,
  ca.dispute_note, vb.full_name as voided_by_name, ca.void_reason, ca.voided_at,
  ca.reverses_id, rv.entry_no as reverses_entry_no, ca.created_at,
  ca.branch_id, b.code as branch_code, ca.cash_session_id
`;

const MOVEMENT_SELECT = `
  select cm.id, cm.type, cm.amount, cm.ref_type, cm.ref_id, cm.created_at,
         sp.full_name as created_by_name,
         p.payment_no, rp.payout_no,
         e.note as expense_note, ec.name as expense_category,
         ca.entry_no as advance_entry_no, ca.purpose as advance_purpose
  from cash_movements cm
  left join staff_profiles sp on sp.user_id = cm.created_by
  left join payments p on cm.ref_type = 'payment' and p.id = cm.ref_id
  left join rider_payouts rp on cm.ref_type = 'rider_payout' and rp.id = cm.ref_id
  left join expenses e on cm.ref_type = 'expense' and e.id = cm.ref_id
  left join expense_categories ec on ec.id = e.category_id
  left join cash_advances ca on cm.ref_type = 'cash_advance' and ca.id = cm.ref_id`;

const ADVANCE_FROM = `
  from cash_advances ca
  join branches b on b.id = ca.branch_id
  join staff_profiles cp on cp.user_id = ca.counterparty_user_id
  left join staff_profiles rb on rb.user_id = ca.recorded_by
  left join staff_profiles vb on vb.user_id = ca.voided_by
  left join cash_advances rv on rv.id = ca.reverses_id
`;

function emptyRows<T>(): Promise<{ rows: T[] }> {
  return Promise.resolve({ rows: [] });
}

async function loadMyBalance(userId: string): Promise<number> {
  const result = await query<{ balance: string }>(
    `select coalesce(sum(case
              when type = 'staff_advance' then amount
              when type = 'staff_advance_repayment' then -amount
              else 0
            end), 0) as balance
     from cash_advances
     where counterparty_user_id = $1
       and status <> 'voided'
       and reverses_id is null`,
    [userId],
  );
  return Number(result.rows[0]?.balance ?? 0);
}

/** Lightweight hub dashboard: only current status + personal counters. */
export async function loadCashHubData(
  staff: AuthStaff,
  branch: AuthBranch,
): Promise<CashHubData> {
  const isOwner = staff.roles.includes("owner");
  const ownerBranchIds = staff.branches.filter((b) => b.isActive).map((b) => b.id);

  const [openResult, lastClosedResult, pendingResult, myBalance, overdueResult] =
    await Promise.all([
      query<CashHubSession>(
        `select cs.id, cs.opened_at, op.full_name as opened_by_name, cs.opening_cash,
                round(cs.opening_cash + coalesce((
                  select sum(cm.amount) from cash_movements cm where cm.session_id = cs.id
                ), 0), 2)::text as expected_cash
         from cash_sessions cs
         left join staff_profiles op on op.user_id = cs.opened_by
         where cs.branch_id = $1 and cs.status = 'open'
         limit 1`,
        [branch.id],
      ),
      query<{ closed_at: string | null; counted_cash: string | null }>(
        `select closed_at, counted_cash from cash_sessions
         where branch_id = $1 and status = 'closed'
         order by closed_at desc nulls last
         limit 1`,
        [branch.id],
      ),
      query<{ count: number }>(
        `select count(*)::int as count from cash_advances
         where counterparty_user_id = $1
           and status = 'recorded'
           and reverses_id is null`,
        [staff.userId],
      ),
      loadMyBalance(staff.userId),
      isOwner && ownerBranchIds.length > 0
        ? query<{ count: number }>(
            `select count(*)::int as count from cash_advances
             where status = 'recorded'
               and reverses_id is null
               and created_at < now() - interval '24 hours'
               and branch_id = any($1::uuid[])`,
            [ownerBranchIds],
          )
        : Promise.resolve({ rows: [{ count: 0 }] }),
    ]);

  return {
    openSession: openResult.rows[0] ?? null,
    lastClosedSession: lastClosedResult.rows[0] ?? null,
    pendingCount: pendingResult.rows[0]?.count ?? 0,
    myBalance,
    ownerOverdueCount: overdueResult.rows[0]?.count ?? 0,
  };
}

export async function loadDrawerData(branch: AuthBranch): Promise<DrawerData> {
  const [openResult, lastClosedResult, movementsResult] = await Promise.all([
    query<CashSessionView>(
      `select ${SESSION_SELECT}
       from cash_sessions cs
       left join staff_profiles op on op.user_id = cs.opened_by
       left join staff_profiles cl on cl.user_id = cs.closed_by
       where cs.branch_id = $1 and cs.status = 'open'
       limit 1`,
      [branch.id],
    ),
    query<CashSessionView>(
      `select ${SESSION_SELECT}
       from cash_sessions cs
       left join staff_profiles op on op.user_id = cs.opened_by
       left join staff_profiles cl on cl.user_id = cs.closed_by
       where cs.branch_id = $1 and cs.status = 'closed'
       order by cs.closed_at desc nulls last
       limit 1`,
      [branch.id],
    ),
    query<CashMovementView>(
      `${MOVEMENT_SELECT}
       where cm.session_id = (
         select id from cash_sessions
          where branch_id = $1 and status = 'open'
          limit 1
       )
       order by cm.created_at, cm.id`,
      [branch.id],
    ),
  ]);

  return {
    openSession: openResult.rows[0] ?? null,
    lastClosedSession: lastClosedResult.rows[0] ?? null,
    movements: movementsResult.rows,
  };
}

export async function loadExpensePageData(branch: AuthBranch): Promise<ExpensePageData> {
  const [openResult, categoriesResult, accountsResult, expensesResult, todayResult] =
    await Promise.all([
      query<{ id: string }>(
        `select id from cash_sessions
         where branch_id = $1 and status = 'open'
         limit 1`,
        [branch.id],
      ),
      query<ExpenseCategoryOption>(
        `select id, name, kind from expense_categories
         where is_active
         order by kind, sort_order, name`,
      ),
      query<MoneyAccountOption>(
        `select id, name, kind, branch_id from money_accounts
         where is_active and (kind <> 'cash_drawer' or branch_id = $1)
         order by sort_order, name`,
        [branch.id],
      ),
      query<ExpenseRow>(
        `select e.id, ec.name as category_name, e.amount,
                to_char(e.incurred_on, 'YYYY-MM-DD') as incurred_on,
                ma.name as account_name, ma.kind as account_kind,
                e.note, e.receipt_path,
                vb.full_name as voided_by_name, e.void_reason, e.voided_at,
                cb.full_name as created_by_name, e.created_at, e.cash_session_id
         from expenses e
         join expense_categories ec on ec.id = e.category_id
         join money_accounts ma on ma.id = e.paid_from_account_id
         left join staff_profiles cb on cb.user_id = e.created_by
         left join staff_profiles vb on vb.user_id = e.voided_by_id
         where e.branch_id = $1
         order by e.created_at desc
         limit 30`,
        [branch.id],
      ),
      query<{ today: string }>(
        `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
      ),
    ]);

  return {
    openSessionId: openResult.rows[0]?.id ?? null,
    categories: categoriesResult.rows,
    accounts: accountsResult.rows,
    expenses: expensesResult.rows,
    today: todayResult.rows[0]?.today ?? new Date().toISOString().slice(0, 10),
  };
}

export async function loadAdvancePageData(branch: AuthBranch): Promise<AdvancePageData> {
  const [openResult, staffResult, advancesResult] = await Promise.all([
    query<{ id: string; opened_at: string; opened_by_name: string | null }>(
      `select cs.id, cs.opened_at, op.full_name as opened_by_name
       from cash_sessions cs
       left join staff_profiles op on op.user_id = cs.opened_by
       where cs.branch_id = $1 and cs.status = 'open'
       limit 1`,
      [branch.id],
    ),
    query<StaffBranchOption>(
      `select sp.user_id, sp.full_name, sp.email,
              coalesce(array_agg(distinct sr.role) filter (where sr.role is not null), '{}') as roles,
              coalesce(bool_or(sr.role = 'owner'), false) as is_owner
       from staff_profiles sp
       join staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = $1
       left join staff_roles sr on sr.user_id = sp.user_id
       where sp.is_active
       group by sp.user_id, sp.full_name, sp.email
       order by sp.full_name`,
      [branch.id],
    ),
    query<CashAdvanceRow>(
      `select ${ADVANCE_SELECT} ${ADVANCE_FROM}
       where ca.branch_id = $1
       order by ca.created_at desc
       limit 30`,
      [branch.id],
    ),
  ]);

  return {
    openSession: openResult.rows[0] ?? null,
    branchStaff: staffResult.rows,
    advances: advancesResult.rows,
  };
}

export async function loadMyAdvancesData(staff: AuthStaff): Promise<MyAdvancesData> {
  const [myAdvancesResult, myBalance] = await Promise.all([
    query<CashAdvanceRow>(
      `select ${ADVANCE_SELECT} ${ADVANCE_FROM}
       where ca.counterparty_user_id = $1
       order by (ca.status = 'recorded') desc, ca.created_at desc
       limit 20`,
      [staff.userId],
    ),
    loadMyBalance(staff.userId),
  ]);
  return { myAdvances: myAdvancesResult.rows, myBalance };
}

export async function loadCashSessionReport(
  branchId: string,
  sessionId: string,
): Promise<CashSessionReportData | null> {
  const sessionResult = await query<CashSessionView>(
    `select ${SESSION_SELECT}
     from cash_sessions cs
     left join staff_profiles op on op.user_id = cs.opened_by
     left join staff_profiles cl on cl.user_id = cs.closed_by
     where cs.id = $2 and cs.branch_id = $1`,
    [branchId, sessionId],
  );
  const session = sessionResult.rows[0];
  if (!session) return null;
  const movementsResult = await query<CashMovementView>(
    `${MOVEMENT_SELECT}
     where cm.session_id = $1
     order by cm.created_at, cm.id`,
    [sessionId],
  );
  return { session, movements: movementsResult.rows };
}

export async function loadHistoryData(
  staff: AuthStaff,
  branch: AuthBranch,
): Promise<HistoryData> {
  const isOwner = staff.roles.includes("owner");
  const [closedResult, balancesResult] = await Promise.all([
    query<ClosedSessionRow>(
      `select cs.id, cs.opened_at, op.full_name as opened_by_name, cs.opening_cash,
              cs.closed_at, cl.full_name as closed_by_name,
              cs.expected_cash, cs.counted_cash, cs.variance, cs.variance_note,
              (select count(*)::int from cash_movements cm where cm.session_id = cs.id) as movement_count
       from cash_sessions cs
       left join staff_profiles op on op.user_id = cs.opened_by
       left join staff_profiles cl on cl.user_id = cs.closed_by
       where cs.branch_id = $1 and cs.status = 'closed'
       order by cs.closed_at desc nulls last
       limit 20`,
      [branch.id],
    ),
    isOwner
      ? query<StaffBalanceRow>(
          `select sp.user_id, sp.full_name,
                  coalesce(array_agg(distinct sr.role) filter (where sr.role is not null), '{}') as roles,
                  coalesce((
                    select sum(case
                                 when ca.type = 'staff_advance' then ca.amount
                                 when ca.type = 'staff_advance_repayment' then -ca.amount
                                 else 0
                               end)
                      from cash_advances ca
                     where ca.counterparty_user_id = sp.user_id
                       and ca.status <> 'voided'
                       and ca.reverses_id is null
                  ), 0) as balance
           from staff_profiles sp
           left join staff_roles sr on sr.user_id = sp.user_id
           where sp.is_active
           group by sp.user_id, sp.full_name
           order by sp.full_name`,
        )
      : emptyRows<StaffBalanceRow>(),
  ]);

  return {
    closedSessions: closedResult.rows,
    staffBalances: balancesResult.rows,
  };
}
