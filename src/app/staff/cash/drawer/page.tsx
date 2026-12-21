import { redirect } from "next/navigation";
import { AlertTriangle, Wallet } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import {
  CASH_FIELD,
  CASH_HELPER,
  CASH_LABEL,
  CASH_PRIMARY_BTN,
  signedPeso,
} from "@/components/cash/styles";
import { closeCashSessionAction, openCashSessionAction } from "@/lib/cash/actions";
import { loadDrawerData, type CashMovementView } from "@/lib/cash/data";
import { hasAdminAccess } from "@/lib/domain/access";
import { computeExpectedCash, movementTypeLabel } from "@/lib/domain/cash";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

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

export default async function CashDrawerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff/cash");
  const params = await searchParams;
  const data = await loadDrawerData(branch);

  const openSession = data.openSession;
  const lastClosed = data.lastClosedSession;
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
  const suggestedOpening = lastClosed?.counted_cash ? Number(lastClosed.counted_cash) : 0;
  const cashOutDisplay = cashOut === 0 ? formatPeso(0) : `−${formatPeso(cashOut)}`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff/cash" label="Cash" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Cash drawer
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} —{" "}
          {openSession
            ? "count the cash and close the drawer at the end of the day/shift."
            : "count the starting cash in the drawer before taking cash."}
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {openSession ? (
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Wallet className="size-4 text-brand-plum" aria-hidden="true" />
              Drawer open
            </CardTitle>
            <CardDescription>
              Opened {formatManilaDateTime(openSession.opened_at)} by{" "}
              {openSession.opened_by_name ?? "staff"} · {branch.code}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="min-w-0 rounded-2xl border border-border bg-background p-3">
                <dt className="text-xs font-medium text-muted-foreground">Starting cash</dt>
                <dd className="mt-0.5 break-words font-heading text-lg font-semibold">
                  {formatPeso(openingCash)}
                </dd>
              </div>
              <div className="min-w-0 rounded-2xl border border-border bg-background p-3">
                <dt className="text-xs font-medium text-muted-foreground">Cash in</dt>
                <dd className="mt-0.5 break-words font-heading text-lg font-semibold text-success">
                  {signedPeso(cashIn)}
                </dd>
              </div>
              <div className="min-w-0 rounded-2xl border border-border bg-background p-3">
                <dt className="text-xs font-medium text-muted-foreground">Cash out</dt>
                <dd className="mt-0.5 break-words font-heading text-lg font-semibold">
                  {cashOutDisplay}
                </dd>
              </div>
              <div className="min-w-0 rounded-2xl border border-primary/30 bg-primary/5 p-3">
                <dt className="text-xs font-medium text-brand-plum-strong">
                  Expected cash in drawer
                </dt>
                <dd className="mt-0.5 break-words font-heading text-lg font-semibold text-brand-plum-strong">
                  {formatPeso(expectedCash)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">
                Cash movements ({data.movements.length})
              </h2>
              {data.movements.length === 0 ? (
                <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
                  No cash movements yet. Cash sales, cash expenses, rider payouts, rider cash
                  remittances and cash advances appear here automatically.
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
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-semibold">
                            {movementTypeLabel(movement.type)}
                          </p>
                          {description ? (
                            <p className="break-words text-xs text-muted-foreground">
                              {description}
                            </p>
                          ) : null}
                          <p className={`break-words ${CASH_HELPER}`}>
                            {movement.created_by_name ?? "system"} ·{" "}
                            {formatManilaDateTime(movement.created_at)}
                          </p>
                        </div>
                        <p
                          className={
                            amount >= 0
                              ? "shrink-0 font-heading text-base font-semibold text-success"
                              : "shrink-0 font-heading text-base font-semibold"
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
              className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-background p-4"
            >
              <h2 className="text-sm font-semibold">Count &amp; close drawer</h2>
              <input type="hidden" name="session_id" value={openSession.id} />
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CASH_LABEL}>Cash counted at closing *</span>
                <input
                  name="counted_cash"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  required
                  defaultValue={expectedCash.toFixed(2)}
                  className={CASH_FIELD}
                />
                <span className={CASH_HELPER}>
                  Expected cash is {formatPeso(expectedCash)}. Difference = counted − expected; a
                  note is required when it is not zero.
                </span>
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CASH_LABEL}>Difference note (required if counted ≠ expected)</span>
                <textarea
                  name="variance_note"
                  rows={2}
                  placeholder="Explain any shortage or overage"
                  className={`${CASH_FIELD} min-h-16 py-2`}
                />
              </label>
              <button type="submit" className={`${CASH_PRIMARY_BTN} w-full sm:w-auto`}>
                Close cash drawer
              </button>
            </form>

            {lastClosed ? (
              <p className={CASH_HELPER}>
                Last closed session:{" "}
                {formatManilaDateTime(lastClosed.closed_at ?? lastClosed.opened_at)} · counted{" "}
                {formatPeso(Number(lastClosed.counted_cash ?? 0))} · difference{" "}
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
              Open cash drawer
            </CardTitle>
            <CardDescription>
              One open drawer per branch. Cash sales, expenses, rider payouts and advances post to
              it automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/5 p-3 text-sm text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>No cash drawer is open for {branch.code}. Open one before taking cash.</p>
            </div>
            <form action={openCashSessionAction} className="flex min-w-0 flex-col gap-3">
              <input type="hidden" name="branch_id" value={branch.id} />
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CASH_LABEL}>Starting cash counted *</span>
                <input
                  name="opening_cash"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  required
                  defaultValue={suggestedOpening.toFixed(2)}
                  className={CASH_FIELD}
                />
                <span className={CASH_HELPER}>
                  {lastClosed
                    ? `Suggested from the last closing count (${formatPeso(suggestedOpening)}).`
                    : "Enter the starting cash counted in the drawer (0 if none)."}
                </span>
              </label>
              <button type="submit" className={`${CASH_PRIMARY_BTN} w-full sm:w-auto`}>
                Open cash drawer
              </button>
            </form>
            {lastClosed ? (
              <p className={CASH_HELPER}>
                Last closed session:{" "}
                {formatManilaDateTime(lastClosed.closed_at ?? lastClosed.opened_at)} · counted{" "}
                {formatPeso(Number(lastClosed.counted_cash ?? 0))} · difference{" "}
                {signedPeso(Number(lastClosed.variance ?? 0))}
                {lastClosed.variance_note ? ` (${lastClosed.variance_note})` : ""}
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
