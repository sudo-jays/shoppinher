import { CheckCircle2, HandCoins } from "lucide-react";

import { AdvanceStatusBadge } from "@/components/cash/advance-status-badge";
import { Badge } from "@/components/ui/badge";
import {
  CASH_DANGER_BTN,
  CASH_FIELD,
  CASH_HELPER,
  CASH_PRIMARY_BTN,
} from "@/components/cash/styles";
import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import {
  acknowledgeCashAdvanceAction,
  disputeCashAdvanceAction,
} from "@/lib/cash/actions";
import { loadMyAdvancesData } from "@/lib/cash/data";
import {
  advanceTypeLabel,
  canAcknowledgeAdvance,
  isAdvanceAcknowledgementOverdue,
} from "@/lib/domain/cash";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

export default async function MyAdvancesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  const params = await searchParams;
  const data = await loadMyAdvancesData(staff);

  const pending = data.myAdvances.filter((advance) =>
    canAcknowledgeAdvance(
      {
        status: advance.status,
        counterpartyUserId: advance.counterparty_user_id,
      },
      staff.userId,
    ),
  );
  const pendingIds = new Set(pending.map((advance) => advance.id));
  const recent = data.myAdvances.filter((advance) => !pendingIds.has(advance.id)).slice(0, 10);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff/cash" label="Cash" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          My cash advances
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — entries where you are the counter-party. Acknowledge what
          you received or gave, or dispute it with a note.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card className="min-w-0">
        <CardContent className="flex min-w-0 flex-col gap-1.5">
          <p className="text-sm font-medium text-muted-foreground">Your advance balance</p>
          <p className="break-words font-heading text-3xl font-semibold tracking-tight">
            {formatPeso(data.myBalance)}
          </p>
          <p className={CASH_HELPER}>
            Staff advances minus repayments, excluding voided entries.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <HandCoins className="size-4 text-brand-plum" aria-hidden="true" />
            Waiting for your acknowledgement{pending.length > 0 ? ` (${pending.length})` : ""}
          </CardTitle>
          <CardDescription>
            Entries recorded by someone else where you are the counter-party.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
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
                    className="min-w-0 rounded-2xl border border-warning/40 bg-warning/5 p-3.5 text-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-mono text-xs font-semibold text-brand-plum-strong">
                          {advance.entry_no} · {advance.branch_code}
                        </p>
                        <p className="mt-0.5 break-words font-semibold">
                          {advanceTypeLabel(advance.type)} · {formatPeso(Number(advance.amount))}
                        </p>
                        <p className="mt-0.5 break-words text-muted-foreground">
                          {advance.purpose}
                        </p>
                        <p className={`mt-1 break-words ${CASH_HELPER}`}>
                          Recorded by {advance.recorded_by_name ?? "staff"} ·{" "}
                          {formatManilaDateTime(advance.created_at)}
                        </p>
                      </div>
                      {overdue ? (
                        <span className="shrink-0">
                          <Badge variant="destructive">Over 24 h</Badge>
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-3 flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start">
                      <form action={acknowledgeCashAdvanceAction} className="min-w-0">
                        <input type="hidden" name="advance_id" value={advance.id} />
                        <button type="submit" className={`${CASH_PRIMARY_BTN} w-full sm:w-auto`}>
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          Acknowledge
                        </button>
                      </form>
                      <details className="min-w-0 flex-1">
                        <summary className="inline-flex min-h-12 cursor-pointer items-center rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary">
                          Dispute…
                        </summary>
                        <form
                          action={disputeCashAdvanceAction}
                          className="mt-2 flex min-w-0 flex-col gap-2"
                        >
                          <input type="hidden" name="advance_id" value={advance.id} />
                          <textarea
                            name="note"
                            required
                            rows={2}
                            placeholder="Explain what is wrong with this entry"
                            className={`${CASH_FIELD} min-h-16 py-2`}
                          />
                          <button
                            type="submit"
                            className={`${CASH_DANGER_BTN} w-full sm:w-auto`}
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
        </CardContent>
      </Card>

      {recent.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HandCoins className="size-4 text-brand-plum" aria-hidden="true" />
              Your recent entries
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2">
              {recent.map((advance) => (
                <li
                  key={advance.id}
                  className="min-w-0 rounded-2xl border border-border bg-card p-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-mono text-xs font-semibold text-brand-plum-strong">
                        {advance.entry_no} · {advance.branch_code}
                      </p>
                      <p className="mt-0.5 break-words font-semibold">
                        {advanceTypeLabel(advance.type)} · {formatPeso(Number(advance.amount))}
                      </p>
                      <p className="mt-0.5 break-words text-muted-foreground">{advance.purpose}</p>
                    </div>
                    <AdvanceStatusBadge status={advance.status} />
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
                      Voided by {advance.voided_by_name ?? "owner"}: {advance.void_reason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
