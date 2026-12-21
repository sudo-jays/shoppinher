import Link from "next/link";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  HandCoins,
  Receipt,
  Wallet,
} from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import {
  acknowledgeCashAdvanceAction,
  closeCashSessionAction,
  disputeCashAdvanceAction,
  openCashSessionAction,
  recordCashAdvanceAction,
  recordExpenseAction,
  voidCashAdvanceAction,
  voidExpenseAction,
} from "@/lib/cash/actions";
import {
  loadCashPageData,
  type CashAdvanceRow,
  type CashMovementView,
  type StaffBranchOption,
} from "@/lib/cash/data";
import { canViewAudit, hasAdminAccess, isStaffRole, ROLE_LABELS } from "@/lib/domain/access";
import {
  advanceStatusLabel,
  advanceTypeLabel,
  canAcknowledgeAdvance,
  canVoidAdvance,
  CASH_ADVANCE_TYPE_META,
  computeExpectedCash,
  isAdvanceAcknowledgementOverdue,
  isCashAdvanceType,
  movementTypeLabel,
} from "@/lib/domain/cash";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

const FIELD =
  "min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
const LABEL = "text-sm font-medium text-foreground";
const HELPER = "text-xs text-muted-foreground";
const PRIMARY_BTN =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-50";
const SECONDARY_BTN =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary";
const DANGER_BTN =
  "inline-flex min-h-12 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/10 px-4 text-sm font-semibold text-destructive hover:bg-destructive/20";

function signedPeso(amount: number): string {
  if (amount === 0) return formatPeso(0);
  return `${amount > 0 ? "+" : "−"}${formatPeso(Math.abs(amount))}`;
}

function rolesText(roles: readonly string[]): string {
  return roles
    .filter(isStaffRole)
    .map((role) => ROLE_LABELS[role])
    .join(" · ");
}

function advanceSignedAmount(advance: CashAdvanceRow): number {
  const amount = Number(advance.amount);
  if (!isCashAdvanceType(advance.type)) return amount;
  return CASH_ADVANCE_TYPE_META[advance.type].direction * amount;
}

function movementDescription(movement: CashMovementView): string {
  if (movement.expense_category || movement.expense_note) {
    return [movement.expense_category, movement.expense_note].filter(Boolean).join(" · ");
  }
  if (movement.advance_entry_no) {
    return [movement.advance_entry_no, movement.advance_purpose].filter(Boolean).join(" · ");
  }
  if (movement.payment_no) return movement.payment_no;
  if (movement.payout_no) return movement.payout_no;
  return movement.ref_type ?? "";
}

function AdvanceStatusBadge({
  status,
  overdue,
}: {
  status: string;
  overdue?: boolean;
}) {
  const tone =
    status === "acknowledged"
      ? "bg-success/10 text-success"
      : status === "disputed"
        ? "bg-destructive/10 text-destructive"
        : status === "voided"
          ? ""
          : "bg-warning/10 text-warning";
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={status === "voided" ? "outline" : "secondary"} className={tone}>
        {advanceStatusLabel(status)}
      </Badge>
      {overdue ? <Badge variant="destructive">Over 24 h</Badge> : null}
    </span>
  );
}

function MyAdvancesSection({
  myAdvances,
  myBalance,
  staffId,
}: {
  myAdvances: CashAdvanceRow[];
  myBalance: number;
  staffId: string;
}) {
  const pending = myAdvances.filter((advance) =>
    canAcknowledgeAdvance(
      {
        status: advance.status,
        counterpartyUserId: advance.counterparty_user_id,
      },
      staffId,
    ),
  );
  const pendingIds = new Set(pending.map((advance) => advance.id));
  const recent = myAdvances.filter((advance) => !pendingIds.has(advance.id)).slice(0, 10);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <HandCoins className="size-4 text-brand-plum" aria-hidden="true" />
          My cash advances
        </CardTitle>
        <CardDescription>
          Entries where you are the counter-party. Acknowledge what you received or gave, or
          dispute it with a note.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="rounded-2xl border border-border bg-background p-3.5">
          <p className="text-xs font-medium text-muted-foreground">Your advance balance</p>
          <p className="mt-0.5 font-heading text-2xl font-semibold tracking-tight">
            {formatPeso(myBalance)}
          </p>
          <p className={`mt-1 ${HELPER}`}>
            Staff advances minus repayments, excluding voided entries.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">
            Waiting for your acknowledgement{pending.length > 0 ? ` (${pending.length})` : ""}
          </h3>
          {pending.length === 0 ? (
            <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
              Nothing waiting for your acknowledgement.
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {pending.map((advance) => {
                const overdue = isAdvanceAcknowledgementOverdue({
                  status: advance.status,
                  created_at: advance.created_at,
                });
                return (
                  <li
                    key={advance.id}
                    className="rounded-2xl border border-warning/40 bg-warning/5 p-3.5 text-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-brand-plum-strong">
                          {advance.entry_no} · {advance.branch_code}
                        </p>
                        <p className="mt-0.5 font-semibold">
                          {advanceTypeLabel(advance.type)} · {formatPeso(Number(advance.amount))}
                        </p>
                        <p className="mt-0.5 text-muted-foreground">{advance.purpose}</p>
                        <p className={`mt-1 ${HELPER}`}>
                          Recorded by {advance.recorded_by_name ?? "staff"} ·{" "}
                          {formatManilaDateTime(advance.created_at)}
                        </p>
                      </div>
                      {overdue ? (
                        <Badge variant="destructive" className="shrink-0">
                          Over 24 h
                        </Badge>
                      ) : null}
                    </div>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
                      <form action={acknowledgeCashAdvanceAction}>
                        <input type="hidden" name="advance_id" value={advance.id} />
                        <button type="submit" className={`${PRIMARY_BTN} w-full sm:w-auto`}>
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          Acknowledge
                        </button>
                      </form>
                      <details className="min-w-0 flex-1">
                        <summary className="inline-flex min-h-12 cursor-pointer items-center rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary">
                          Dispute…
                        </summary>
                        <form action={disputeCashAdvanceAction} className="mt-2 flex flex-col gap-2">
                          <input type="hidden" name="advance_id" value={advance.id} />
                          <textarea
                            name="note"
                            required
                            rows={2}
                            placeholder="Explain what is wrong with this entry"
                            className={`${FIELD} min-h-16 py-2`}
                          />
                          <button
                            type="submit"
                            className={`${DANGER_BTN} w-full sm:w-auto`}
                          >
                            Submit dispute
                          </button>
                        </form>
                      </details>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {recent.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Your recent entries</h3>
            <ul className="flex flex-col gap-2">
              {recent.map((advance) => (
                <li
                  key={advance.id}
                  className="rounded-2xl border border-border bg-card p-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-brand-plum-strong">
                        {advance.entry_no} · {advance.branch_code}
                      </p>
                      <p className="mt-0.5 font-semibold">
                        {advanceTypeLabel(advance.type)} · {formatPeso(Number(advance.amount))}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">{advance.purpose}</p>
                    </div>
                    <AdvanceStatusBadge status={advance.status} />
                  </div>
                  {advance.acknowledged_at ? (
                    <p className={`mt-1 ${HELPER}`}>
                      Acknowledged {formatManilaDateTime(advance.acknowledged_at)}
                    </p>
                  ) : null}
                  {advance.dispute_note ? (
                    <p className="mt-1 text-xs text-destructive">
                      Dispute note: {advance.dispute_note}
                    </p>
                  ) : null}
                  {advance.void_reason ? (
                    <p className={`mt-1 ${HELPER}`}>
                      Voided by {advance.voided_by_name ?? "owner"}: {advance.void_reason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function RecentExpenses({
  expenses,
  canVoid,
}: {
  expenses: Awaited<ReturnType<typeof loadCashPageData>>["expenses"];
  canVoid: boolean;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Receipt className="size-4 text-brand-plum" aria-hidden="true" />
          Recent expenses
        </CardTitle>
        <CardDescription>Newest 30 expenses for this branch. Voided rows stay visible.</CardDescription>
      </CardHeader>
      <CardContent>
        {expenses.length === 0 ? (
          <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
            No expenses recorded yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {expenses.map((expense) => {
              const voided = Boolean(expense.voided_by_name);
              return (
                <li
                  key={expense.id}
                  className={
                    voided
                      ? "rounded-2xl border border-border bg-card p-3.5 text-sm opacity-70"
                      : "rounded-2xl border border-border bg-card p-3.5 text-sm shadow-sm"
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {expense.category_name} · {formatPeso(Number(expense.amount))}
                      </p>
                      <p className={`mt-0.5 ${HELPER}`}>
                        {formatManilaDate(expense.incurred_on)} · {expense.account_name} ·{" "}
                        {expense.created_by_name ?? "staff"} ·{" "}
                        {formatManilaDateTime(expense.created_at)}
                      </p>
                      {expense.note ? <p className="mt-1">{expense.note}</p> : null}
                    </div>
                    {voided ? <Badge variant="outline">Voided</Badge> : null}
                  </div>
                  {expense.receipt_path ? (
                    <Link
                      href={`/api/files/${expense.receipt_path}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-brand-plum underline-offset-4 hover:underline"
                    >
                      <Receipt className="size-3.5" aria-hidden="true" />
                      View receipt
                    </Link>
                  ) : null}
                  {voided ? (
                    <p className={`mt-1 ${HELPER}`}>
                      Voided by {expense.voided_by_name}
                      {expense.voided_at
                        ? ` on ${formatManilaDateTime(expense.voided_at)}`
                        : ""}
                      {expense.void_reason ? `: ${expense.void_reason}` : ""}
                    </p>
                  ) : null}
                  {canVoid && !voided ? (
                    <details className="mt-2">
                      <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-lg px-2 text-xs font-semibold text-destructive hover:bg-destructive/10">
                        Void expense…
                      </summary>
                      <form
                        action={voidExpenseAction}
                        className="mt-2 flex flex-col gap-2 sm:flex-row"
                      >
                        <input type="hidden" name="expense_id" value={expense.id} />
                        <input
                          name="reason"
                          required
                          placeholder="Reason for voiding"
                          className={FIELD}
                        />
                        <button type="submit" className={`${DANGER_BTN} sm:w-auto`}>
                          Void expense
                        </button>
                      </form>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RecentAdvances({
  advances,
  roles,
}: {
  advances: CashAdvanceRow[];
  roles: readonly string[];
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Banknote className="size-4 text-brand-plum" aria-hidden="true" />
          Recent cash advances &amp; withdrawals
        </CardTitle>
        <CardDescription>
          Newest 40 entries for this branch. Voiding keeps the original and adds a reversal.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {advances.length === 0 ? (
          <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
            No cash advances or withdrawals recorded yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {advances.map((advance) => {
              const overdue = isAdvanceAcknowledgementOverdue({
                status: advance.status,
                created_at: advance.created_at,
              });
              const canVoid = canVoidAdvance(roles, {
                status: advance.status,
                reverses_id: advance.reverses_id,
              });
              return (
                <li
                  key={advance.id}
                  className={
                    advance.status === "voided"
                      ? "rounded-2xl border border-border bg-card p-3.5 text-sm opacity-75"
                      : "rounded-2xl border border-border bg-card p-3.5 text-sm shadow-sm"
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-brand-plum-strong">
                        {advance.entry_no}
                        {advance.reverses_entry_no
                          ? ` · reversal of ${advance.reverses_entry_no}`
                          : ""}
                      </p>
                      <p className="mt-0.5 font-semibold">
                        {advanceTypeLabel(advance.type)} ·{" "}
                        {signedPeso(advanceSignedAmount(advance))}
                      </p>
                      <p className="mt-0.5">{advance.purpose}</p>
                      <p className={`mt-1 ${HELPER}`}>
                        Counter-party: {advance.counterparty_name} · Recorded by{" "}
                        {advance.recorded_by_name ?? "staff"} ·{" "}
                        {formatManilaDateTime(advance.created_at)}
                      </p>
                    </div>
                    <AdvanceStatusBadge status={advance.status} overdue={overdue} />
                  </div>
                  {advance.acknowledged_at ? (
                    <p className={`mt-1 ${HELPER}`}>
                      Acknowledged {formatManilaDateTime(advance.acknowledged_at)}
                    </p>
                  ) : null}
                  {advance.dispute_note ? (
                    <p className="mt-1 text-xs text-destructive">
                      Dispute note: {advance.dispute_note}
                    </p>
                  ) : null}
                  {advance.void_reason ? (
                    <p className={`mt-1 ${HELPER}`}>
                      Voided by {advance.voided_by_name ?? "owner"}
                      {advance.voided_at
                        ? ` on ${formatManilaDateTime(advance.voided_at)}`
                        : ""}
                      : {advance.void_reason}
                    </p>
                  ) : null}
                  {canVoid ? (
                    <details className="mt-2">
                      <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-lg px-2 text-xs font-semibold text-destructive hover:bg-destructive/10">
                        Void entry…
                      </summary>
                      <form
                        action={voidCashAdvanceAction}
                        className="mt-2 flex flex-col gap-2 sm:flex-row"
                      >
                        <input type="hidden" name="advance_id" value={advance.id} />
                        <input
                          name="reason"
                          required
                          placeholder="Reason for voiding"
                          className={FIELD}
                        />
                        <button type="submit" className={`${DANGER_BTN} sm:w-auto`}>
                          Void entry
                        </button>
                      </form>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function StaffBalances({
  balances,
}: {
  balances: Awaited<ReturnType<typeof loadCashPageData>>["staffBalances"];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Wallet className="size-4 text-brand-plum" aria-hidden="true" />
          Staff advance balances
        </CardTitle>
        <CardDescription>
          Advances minus repayments across all branches, excluding voided entries.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {balances.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active staff accounts.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {balances.map((row) => {
              const balance = Number(row.balance);
              return (
                <li
                  key={row.user_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{row.full_name}</p>
                    <p className={HELPER}>{rolesText(row.roles) || "No roles"}</p>
                  </div>
                  <p
                    className={
                      balance > 0
                        ? "font-heading text-base font-semibold text-destructive"
                        : "font-heading text-base font-semibold text-muted-foreground"
                    }
                  >
                    {formatPeso(balance)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default async function StaffCashPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  const params = await searchParams;
  const canManage = hasAdminAccess(staff.roles);
  const isOwner = canViewAudit(staff.roles);
  const data = await loadCashPageData(staff, branch);

  const openSession = data.openSession;
  const openingCash = Number(openSession?.opening_cash ?? 0);
  const expectedCash = computeExpectedCash(
    openingCash,
    data.movements.map((movement) => ({ amount: movement.amount })),
  );
  const cashIn = data.movements.reduce((sum, movement) => {
    const amount = Number(movement.amount);
    return amount > 0 ? sum + amount : sum;
  }, 0);
  const cashOut = data.movements.reduce((sum, movement) => {
    const amount = Number(movement.amount);
    return amount < 0 ? sum - amount : sum;
  }, 0);

  const cashDrawerAccount =
    data.accounts.find(
      (account) => account.kind === "cash_drawer" && account.branch_id === branch.id,
    ) ?? null;
  const nonDrawerAccount = data.accounts.find((account) => account.kind !== "cash_drawer") ?? null;
  const defaultAccountId =
    openSession && cashDrawerAccount
      ? cashDrawerAccount.id
      : (nonDrawerAccount?.id ?? data.accounts[0]?.id ?? "");

  const lastClosed = data.lastClosedSession;
  const suggestedOpening = lastClosed?.counted_cash ? Number(lastClosed.counted_cash) : 0;

  const ownerCounterparties: StaffBranchOption[] = data.branchStaff.filter(
    (option) => option.is_owner && option.user_id !== staff.userId,
  );
  const staffCounterparties: StaffBranchOption[] = data.branchStaff.filter(
    (option) => option.user_id !== staff.userId,
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff" label="Home" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
          {canManage ? "Cash drawer" : "My cash advances"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} —{" "}
          {canManage
            ? "open and close the drawer, log quick expenses and record cash advances or withdrawals."
            : "acknowledge or dispute cash entries where you are the counter-party, and see your advance balance."}
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {!canManage ? (
        <MyAdvancesSection
          myAdvances={data.myAdvances}
          myBalance={data.myBalance}
          staffId={staff.userId}
        />
      ) : (
        <>
          {openSession ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Wallet className="size-4 text-brand-plum" aria-hidden="true" />
                  Cash session open
                </CardTitle>
                <CardDescription>
                  Opened {formatManilaDateTime(openSession.opened_at)} by{" "}
                  {openSession.opened_by_name ?? "staff"} · {branch.code}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-2xl border border-border bg-background p-3">
                    <dt className="text-xs font-medium text-muted-foreground">Opening cash</dt>
                    <dd className="mt-0.5 font-heading text-lg font-semibold">
                      {formatPeso(openingCash)}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-border bg-background p-3">
                    <dt className="text-xs font-medium text-muted-foreground">Cash in</dt>
                    <dd className="mt-0.5 font-heading text-lg font-semibold text-success">
                      {signedPeso(cashIn)}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-border bg-background p-3">
                    <dt className="text-xs font-medium text-muted-foreground">Cash out</dt>
                    <dd className="mt-0.5 font-heading text-lg font-semibold">
                      −{formatPeso(cashOut)}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-primary/30 bg-primary/5 p-3">
                    <dt className="text-xs font-medium text-brand-plum-strong">
                      Expected cash in drawer
                    </dt>
                    <dd className="mt-0.5 font-heading text-lg font-semibold text-brand-plum-strong">
                      {formatPeso(expectedCash)}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">
                    Cash movements ({data.movements.length})
                  </h3>
                  {data.movements.length === 0 ? (
                    <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
                      No cash movements yet. Cash sales, cash expenses, rider payouts and cash
                      advances appear here automatically.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {data.movements.map((movement) => {
                        const amount = Number(movement.amount);
                        const description = movementDescription(movement);
                        return (
                          <li
                            key={movement.id}
                            className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold">{movementTypeLabel(movement.type)}</p>
                              {description ? (
                                <p className="text-xs text-muted-foreground">{description}</p>
                              ) : null}
                              <p className={HELPER}>
                                {movement.created_by_name ?? "system"} ·{" "}
                                {formatManilaDateTime(movement.created_at)}
                              </p>
                            </div>
                            <p
                              className={
                                amount >= 0
                                  ? "font-heading text-base font-semibold text-success"
                                  : "font-heading text-base font-semibold"
                              }
                            >
                              {signedPeso(amount)}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <form
                  action={closeCashSessionAction}
                  className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4"
                >
                  <h3 className="text-sm font-semibold">Close cash session</h3>
                  <input type="hidden" name="session_id" value={openSession.id} />
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>Counted cash in drawer *</span>
                    <input
                      name="counted_cash"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      required
                      defaultValue={expectedCash.toFixed(2)}
                      className={FIELD}
                    />
                    <span className={HELPER}>
                      Expected cash is {formatPeso(expectedCash)}. Variance = counted − expected; a
                      note is required when it is not zero.
                    </span>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>Variance note (required if counted ≠ expected)</span>
                    <textarea
                      name="variance_note"
                      rows={2}
                      placeholder="Explain any shortage or overage"
                      className={`${FIELD} min-h-16 py-2`}
                    />
                  </label>
                  <button type="submit" className={`${PRIMARY_BTN} w-full sm:w-auto`}>
                    Close cash session
                  </button>
                </form>

                {lastClosed ? (
                  <p className={HELPER}>
                    Last closed session: {formatManilaDateTime(lastClosed.closed_at ?? lastClosed.opened_at)}{" "}
                    · counted {formatPeso(Number(lastClosed.counted_cash ?? 0))} · variance{" "}
                    {signedPeso(Number(lastClosed.variance ?? 0))}
                    {lastClosed.variance_note ? ` (${lastClosed.variance_note})` : ""}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Wallet className="size-4 text-brand-plum" aria-hidden="true" />
                  Open cash session
                </CardTitle>
                <CardDescription>
                  One open session per branch. Cash sales, expenses, rider payouts and advances
                  post to it automatically.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/5 p-3 text-sm text-warning">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>No cash session is open for {branch.code}. Open one before taking cash.</p>
                </div>
                <form action={openCashSessionAction} className="flex flex-col gap-3">
                  <input type="hidden" name="branch_id" value={branch.id} />
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>Opening cash counted *</span>
                    <input
                      name="opening_cash"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      required
                      defaultValue={suggestedOpening.toFixed(2)}
                      className={FIELD}
                    />
                    <span className={HELPER}>
                      {lastClosed
                        ? `Suggested from the last closing count (${formatPeso(suggestedOpening)}).`
                        : "Enter the starting cash counted in the drawer (0 if none)."}
                    </span>
                  </label>
                  <button type="submit" className={`${PRIMARY_BTN} w-full sm:w-auto`}>
                    Open cash session
                  </button>
                </form>
                {lastClosed ? (
                  <p className={HELPER}>
                    Last closed session: {formatManilaDateTime(lastClosed.closed_at ?? lastClosed.opened_at)}{" "}
                    · counted {formatPeso(Number(lastClosed.counted_cash ?? 0))} · variance{" "}
                    {signedPeso(Number(lastClosed.variance ?? 0))}
                    {lastClosed.variance_note ? ` (${lastClosed.variance_note})` : ""}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Receipt className="size-4 text-brand-plum" aria-hidden="true" />
                  Quick expense
                </CardTitle>
                <CardDescription>
                  Record a spend right away. Cash-drawer expenses post to the open session as cash
                  out.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  action={recordExpenseAction}
                  encType="multipart/form-data"
                  className="flex flex-col gap-3"
                >
                  <input type="hidden" name="branch_id" value={branch.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1">
                      <span className={LABEL}>Category *</span>
                      <select
                        name="category_id"
                        required
                        defaultValue={data.categories[0]?.id ?? ""}
                        className={FIELD}
                      >
                        {data.categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className={LABEL}>Amount *</span>
                      <input
                        name="amount"
                        type="number"
                        inputMode="decimal"
                        min="0.01"
                        step="0.01"
                        required
                        placeholder="0.00"
                        className={FIELD}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className={LABEL}>Paid from *</span>
                      <select
                        name="paid_from_account_id"
                        required
                        defaultValue={defaultAccountId}
                        className={FIELD}
                      >
                        {data.accounts.map((account) => (
                          <option
                            key={account.id}
                            value={account.id}
                            disabled={account.kind === "cash_drawer" && !openSession}
                          >
                            {account.name}
                            {account.kind === "cash_drawer" && !openSession
                              ? " (open cash session first)"
                              : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className={LABEL}>Date *</span>
                      <input
                        name="incurred_on"
                        type="date"
                        required
                        defaultValue={data.today}
                        className={FIELD}
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>Note</span>
                    <input
                      name="note"
                      placeholder="What was it for?"
                      className={FIELD}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>Receipt photo</span>
                    <input
                      name="receipt"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2.5 text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-foreground"
                    />
                    <span className={HELPER}>JPG, PNG or WebP up to 5 MB. Optional.</span>
                  </label>
                  <button
                    type="submit"
                    className={`${PRIMARY_BTN} w-full sm:w-auto`}
                    disabled={data.categories.length === 0 || data.accounts.length === 0}
                  >
                    Save expense
                  </button>
                </form>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Banknote className="size-4 text-brand-plum" aria-hidden="true" />
                  Cash advances &amp; withdrawals
                </CardTitle>
                <CardDescription>
                  Two-party entries: the recorded counter-party must acknowledge on their own
                  login.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {!openSession ? (
                  <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
                    Open the cash drawer first — every advance or withdrawal affects the drawer
                    expected cash.
                  </p>
                ) : (
                  <>
                    <form
                      action={recordCashAdvanceAction}
                      className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-3.5"
                    >
                      <input type="hidden" name="branch_id" value={branch.id} />
                      <p className="text-sm font-semibold">Owner cash entry</p>
                      <p className={HELPER}>
                        Cashier/store staff logs it; an owner acknowledges.
                      </p>
                      {ownerCounterparties.length === 0 ? (
                        <p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">
                          Another owner assigned to {branch.code} is needed as the counter-party.
                          Ask a cashier to record your entry.
                        </p>
                      ) : (
                        <>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Type *</span>
                            <select
                              name="type"
                              required
                              defaultValue="owner_withdrawal"
                              className={FIELD}
                            >
                              <option value="owner_withdrawal">
                                Owner withdrawal — owner takes cash
                              </option>
                              <option value="owner_cash_in">
                                Owner cash in — owner adds cash
                              </option>
                            </select>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Counter-party owner *</span>
                            <select
                              name="counterparty_user_id"
                              required
                              defaultValue=""
                              className={FIELD}
                            >
                              <option value="">Choose owner…</option>
                              {ownerCounterparties.map((person) => (
                                <option key={person.user_id} value={person.user_id}>
                                  {person.full_name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Amount *</span>
                            <input
                              name="amount"
                              type="number"
                              inputMode="decimal"
                              min="0.01"
                              step="0.01"
                              required
                              placeholder="0.00"
                              className={FIELD}
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Purpose *</span>
                            <input
                              name="purpose"
                              required
                              placeholder="e.g. Owner cash withdrawal for supplies"
                              className={FIELD}
                            />
                          </label>
                          <button type="submit" className={`${SECONDARY_BTN} w-full sm:w-auto`}>
                            Record owner cash entry
                          </button>
                        </>
                      )}
                    </form>

                    <form
                      action={recordCashAdvanceAction}
                      className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-3.5"
                    >
                      <input type="hidden" name="branch_id" value={branch.id} />
                      <p className="text-sm font-semibold">Staff advance</p>
                      <p className={HELPER}>
                        Owner or cashier logs it; the staff member acknowledges.
                      </p>
                      {staffCounterparties.length === 0 ? (
                        <p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">
                          No other active staff assigned to {branch.code} for the counter-party.
                        </p>
                      ) : (
                        <>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Type *</span>
                            <select
                              name="type"
                              required
                              defaultValue="staff_advance"
                              className={FIELD}
                            >
                              <option value="staff_advance">
                                Staff advance — staff borrows cash
                              </option>
                              <option value="staff_advance_repayment">
                                Staff advance repayment — staff pays back
                              </option>
                            </select>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Counter-party staff *</span>
                            <select
                              name="counterparty_user_id"
                              required
                              defaultValue=""
                              className={FIELD}
                            >
                              <option value="">Choose staff member…</option>
                              {staffCounterparties.map((person) => (
                                <option key={person.user_id} value={person.user_id}>
                                  {person.full_name}
                                  {person.roles.length > 0 ? ` (${rolesText(person.roles)})` : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Amount *</span>
                            <input
                              name="amount"
                              type="number"
                              inputMode="decimal"
                              min="0.01"
                              step="0.01"
                              required
                              placeholder="0.00"
                              className={FIELD}
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className={LABEL}>Purpose *</span>
                            <input
                              name="purpose"
                              required
                              placeholder="e.g. Cash advance for personal errand"
                              className={FIELD}
                            />
                          </label>
                          <button type="submit" className={`${SECONDARY_BTN} w-full sm:w-auto`}>
                            Record staff entry
                          </button>
                        </>
                      )}
                    </form>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <MyAdvancesSection
            myAdvances={data.myAdvances}
            myBalance={data.myBalance}
            staffId={staff.userId}
          />

          <div className="grid gap-5 lg:grid-cols-2">
            <RecentExpenses expenses={data.expenses} canVoid={isOwner} />
            <RecentAdvances
              advances={data.advances}
              roles={staff.roles}
            />
          </div>

          {isOwner ? <StaffBalances balances={data.staffBalances} /> : null}
        </>
      )}
    </div>
  );
}
