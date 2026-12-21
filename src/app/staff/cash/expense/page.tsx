import Link from "next/link";
import { redirect } from "next/navigation";
import { Receipt } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CASH_DANGER_BTN,
  CASH_FIELD,
  CASH_HELPER,
  CASH_LABEL,
  CASH_PRIMARY_BTN,
} from "@/components/cash/styles";
import { requireWorkingBranch } from "@/lib/auth/session";
import { recordExpenseAction, voidExpenseAction } from "@/lib/cash/actions";
import { loadExpensePageData, type ExpenseRow } from "@/lib/cash/data";
import { canViewAudit, hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

function RecentExpenses({
  expenses,
  canVoid,
}: {
  expenses: ExpenseRow[];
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
                      ? "min-w-0 rounded-2xl border border-border bg-card p-3.5 text-sm opacity-70"
                      : "min-w-0 rounded-2xl border border-border bg-card p-3.5 text-sm shadow-sm"
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold">
                        {expense.category_name} · {formatPeso(Number(expense.amount))}
                      </p>
                      <p className={`break-words ${CASH_HELPER}`}>
                        {formatManilaDate(expense.incurred_on)} · {expense.account_name} ·{" "}
                        {expense.created_by_name ?? "staff"} ·{" "}
                        {formatManilaDateTime(expense.created_at)}
                      </p>
                      {expense.note ? <p className="break-words">{expense.note}</p> : null}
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
                    <p className={`mt-1 break-words ${CASH_HELPER}`}>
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
                        className="mt-2 flex min-w-0 flex-col gap-2 sm:flex-row"
                      >
                        <input type="hidden" name="expense_id" value={expense.id} />
                        <input
                          name="reason"
                          required
                          placeholder="Reason for voiding"
                          className={CASH_FIELD}
                        />
                        <button
                          type="submit"
                          className={`${CASH_DANGER_BTN} w-full sm:w-auto`}
                        >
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

export default async function CashExpensePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff/cash");
  const params = await searchParams;
  const isOwner = canViewAudit(staff.roles);
  const data = await loadExpensePageData(branch);

  const openSession = Boolean(data.openSessionId);
  const cashDrawerAccount =
    data.accounts.find(
      (account) => account.kind === "cash_drawer" && account.branch_id === branch.id,
    ) ?? null;
  const nonDrawerAccount = data.accounts.find((account) => account.kind !== "cash_drawer") ?? null;
  const defaultAccountId =
    openSession && cashDrawerAccount
      ? cashDrawerAccount.id
      : (nonDrawerAccount?.id ?? data.accounts[0]?.id ?? "");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff/cash" label="Cash" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Record expense
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — record a spend right away. Cash-drawer expenses post to
          the open drawer automatically.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Receipt className="size-4 text-brand-plum" aria-hidden="true" />
              Quick expense
            </CardTitle>
            <CardDescription>
              Category, amount, paid-from account, optional note and receipt photo.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              action={recordExpenseAction}
              encType="multipart/form-data"
              className="flex min-w-0 flex-col gap-3"
            >
              <input type="hidden" name="branch_id" value={branch.id} />
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CASH_LABEL}>Category *</span>
                <select
                  name="category_id"
                  required
                  defaultValue={data.categories[0]?.id ?? ""}
                  className={CASH_FIELD}
                >
                  {data.categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1">
                  <span className={CASH_LABEL}>Amount *</span>
                  <input
                    name="amount"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    required
                    placeholder="0.00"
                    className={CASH_FIELD}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1">
                  <span className={CASH_LABEL}>Date *</span>
                  <input
                    name="incurred_on"
                    type="date"
                    required
                    defaultValue={data.today}
                    className={CASH_FIELD}
                  />
                </label>
              </div>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CASH_LABEL}>Paid from *</span>
                <select
                  name="paid_from_account_id"
                  required
                  defaultValue={defaultAccountId}
                  className={CASH_FIELD}
                >
                  {data.accounts.map((account) => (
                    <option
                      key={account.id}
                      value={account.id}
                      disabled={account.kind === "cash_drawer" && !openSession}
                    >
                      {account.name}
                      {account.kind === "cash_drawer" && !openSession
                        ? " (open cash drawer first)"
                        : ""}
                    </option>
                  ))}
                </select>
                {!openSession && cashDrawerAccount ? (
                  <span className={CASH_HELPER}>
                    Cash-drawer expenses need an open drawer.{" "}
                    <Link
                      href="/staff/cash/drawer"
                      className="font-semibold text-brand-plum underline-offset-4 hover:underline"
                    >
                      Open cash drawer
                    </Link>
                  </span>
                ) : (
                  <span className={CASH_HELPER}>
                    Cash-drawer expenses post to the open drawer; GCash/Maribank/BDO/owner&apos;s
                    pocket do not affect the drawer.
                  </span>
                )}
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CASH_LABEL}>Note</span>
                <input name="note" placeholder="What was it for?" className={CASH_FIELD} />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CASH_LABEL}>Receipt photo</span>
                <input
                  name="receipt"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2.5 text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-foreground"
                />
                <span className={CASH_HELPER}>JPG, PNG or WebP up to 5 MB. Optional.</span>
              </label>
              <button
                type="submit"
                className={`${CASH_PRIMARY_BTN} w-full sm:w-auto`}
                disabled={data.categories.length === 0 || data.accounts.length === 0}
              >
                Save expense
              </button>
            </form>
          </CardContent>
        </Card>

        <div className="min-w-0 lg:col-span-3">
          <RecentExpenses expenses={data.expenses} canVoid={isOwner} />
        </div>
      </div>
    </div>
  );
}
