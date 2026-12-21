import Link from "next/link";
import { redirect } from "next/navigation";
import { Banknote } from "lucide-react";

import { AdvanceStatusBadge } from "@/components/cash/advance-status-badge";
import {
  CASH_DANGER_BTN,
  CASH_FIELD,
  CASH_HELPER,
  CASH_PRIMARY_BTN,
  signedPeso,
} from "@/components/cash/styles";
import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { voidCashAdvanceAction } from "@/lib/cash/actions";
import { loadAdvancePageData, type CashAdvanceRow } from "@/lib/cash/data";
import { hasAdminAccess } from "@/lib/domain/access";
import {
  advanceTypeLabel,
  canVoidAdvance,
  CASH_ADVANCE_TYPE_META,
  isAdvanceAcknowledgementOverdue,
  isCashAdvanceType,
} from "@/lib/domain/cash";
import { formatManilaDateTime } from "@/lib/domain/format";
import { CashAdvanceForm, type CashCounterparty } from "./cash-advance-form";

export const instant = false;

function advanceSignedAmount(advance: CashAdvanceRow): number {
  const amount = Number(advance.amount);
  if (!isCashAdvanceType(advance.type)) return amount;
  return CASH_ADVANCE_TYPE_META[advance.type].direction * amount;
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
          Newest 30 entries for this branch. Voiding keeps the original and adds a reversal.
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
                      ? "min-w-0 rounded-2xl border border-border bg-card p-3.5 text-sm opacity-75"
                      : "min-w-0 rounded-2xl border border-border bg-card p-3.5 text-sm shadow-sm"
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-mono text-xs font-semibold text-brand-plum-strong">
                        {advance.entry_no}
                        {advance.reverses_entry_no
                          ? ` · reversal of ${advance.reverses_entry_no}`
                          : ""}
                      </p>
                      <p className="mt-0.5 break-words font-semibold">
                        {advanceTypeLabel(advance.type)} ·{" "}
                        {signedPeso(advanceSignedAmount(advance))}
                      </p>
                      <p className="mt-0.5 break-words">{advance.purpose}</p>
                      <p className={`mt-1 break-words ${CASH_HELPER}`}>
                        Counter-party: {advance.counterparty_name} · Recorded by{" "}
                        {advance.recorded_by_name ?? "staff"} ·{" "}
                        {formatManilaDateTime(advance.created_at)}
                      </p>
                    </div>
                    <AdvanceStatusBadge status={advance.status} overdue={overdue} />
                  </div>
                  {advance.acknowledged_at ? (
                    <p className={`mt-1 ${CASH_HELPER}`}>
                      Acknowledged {formatManilaDateTime(advance.acknowledged_at)}
                    </p>
                  ) : null}
                  {advance.dispute_note ? (
                    <p className="mt-1 break-words text-xs text-destructive">
                      Dispute note: {advance.dispute_note}
                    </p>
                  ) : null}
                  {advance.void_reason ? (
                    <p className={`mt-1 break-words ${CASH_HELPER}`}>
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
                        className="mt-2 flex min-w-0 flex-col gap-2 sm:flex-row"
                      >
                        <input type="hidden" name="advance_id" value={advance.id} />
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

export default async function CashAdvancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff/cash");
  const params = await searchParams;
  const data = await loadAdvancePageData(branch);

  const ownerCounterparties: CashCounterparty[] = data.branchStaff
    .filter((person) => person.is_owner && person.user_id !== staff.userId)
    .map((person) => ({
      user_id: person.user_id,
      full_name: person.full_name,
      roles: person.roles,
    }));
  const staffCounterparties: CashCounterparty[] = data.branchStaff
    .filter((person) => person.user_id !== staff.userId)
    .map((person) => ({
      user_id: person.user_id,
      full_name: person.full_name,
      roles: person.roles,
    }));

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff/cash" label="Cash" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Cash advances &amp; withdrawals
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — two-party entries: the counter-party must acknowledge on
          their own login.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {!data.openSession ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">
              Open the cash drawer first — every advance or withdrawal changes the drawer expected
              cash.
            </p>
            <Link href="/staff/cash/drawer" className={CASH_PRIMARY_BTN}>
              Open cash drawer
            </Link>
          </CardContent>
        </Card>
      ) : (
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Banknote className="size-4 text-brand-plum" aria-hidden="true" />
              Record a cash entry
            </CardTitle>
            <CardDescription>
              Drawer opened {formatManilaDateTime(data.openSession.opened_at)} by{" "}
              {data.openSession.opened_by_name ?? "staff"}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CashAdvanceForm
              branchId={branch.id}
              ownerCounterparties={ownerCounterparties}
              staffCounterparties={staffCounterparties}
            />
          </CardContent>
        </Card>
      )}

      <RecentAdvances advances={data.advances} roles={staff.roles} />
    </div>
  );
}
