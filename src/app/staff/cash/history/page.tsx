import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, History, Wallet } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CASH_HELPER, rolesText, signedPeso } from "@/components/cash/styles";
import { requireWorkingBranch } from "@/lib/auth/session";
import { loadHistoryData } from "@/lib/cash/data";
import { canViewAudit, hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

export default async function CashHistoryPage() {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff/cash");
  const isOwner = canViewAudit(staff.roles);
  const data = await loadHistoryData(staff, branch);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff/cash" label="Cash" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Cash history
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — past cash drawers and variances.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4 text-brand-plum" aria-hidden="true" />
            Past cash drawers
          </CardTitle>
          <CardDescription>
            Newest 20 closed sessions for this branch, with expected vs counted cash and variance
            notes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.closedSessions.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
              No closed cash drawers yet. Open a drawer from the Cash page, then count and close it
              when done.
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {data.closedSessions.map((session) => {
                const variance = Number(session.variance ?? 0);
                const varianceTone =
                  variance === 0
                    ? "text-success"
                    : variance < 0
                      ? "text-destructive"
                      : "text-warning";
                return (
                  <li
                    key={session.id}
                    className="min-w-0 rounded-2xl border border-border bg-card p-3.5 text-sm shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-semibold">
                          {session.closed_at
                            ? formatManilaDateTime(session.closed_at)
                            : "Closed session"}
                        </p>
                        <p className={`break-words ${CASH_HELPER}`}>
                          Opened{" "}
                          {formatManilaDateTime(session.opened_at)} by{" "}
                          {session.opened_by_name ?? "staff"} · Closed by{" "}
                          {session.closed_by_name ?? "staff"} ·{" "}
                          {session.movement_count} movement
                          {session.movement_count === 1 ? "" : "s"}
                        </p>
                      </div>
                      <p
                        className={`shrink-0 font-heading text-base font-semibold ${varianceTone}`}
                      >
                        {signedPeso(variance)}
                      </p>
                    </div>
                    <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
                      <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-border bg-background p-2.5 sm:flex-col sm:items-start">
                        <dt className="shrink-0 text-muted-foreground">Starting cash</dt>
                        <dd className="min-w-0 break-words text-right font-semibold sm:text-left">
                          {formatPeso(Number(session.opening_cash))}
                        </dd>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-border bg-background p-2.5 sm:flex-col sm:items-start">
                        <dt className="shrink-0 text-muted-foreground">Expected</dt>
                        <dd className="min-w-0 break-words text-right font-semibold sm:text-left">
                          {formatPeso(Number(session.expected_cash ?? 0))}
                        </dd>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-border bg-background p-2.5 sm:flex-col sm:items-start">
                        <dt className="shrink-0 text-muted-foreground">Counted</dt>
                        <dd className="min-w-0 break-words text-right font-semibold sm:text-left">
                          {formatPeso(Number(session.counted_cash ?? 0))}
                        </dd>
                      </div>
                    </dl>
                    {session.variance_note ? (
                      <p className={`mt-2 break-words ${CASH_HELPER}`}>
                        Variance note: {session.variance_note}
                      </p>
                    ) : null}
                    <Link
                      href={`/staff/cash/history/${session.id}`}
                      className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold text-brand-plum transition-colors hover:bg-secondary"
                    >
                      View session report
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {isOwner ? (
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
            {data.staffBalances.length === 0 ? (
              <p className="text-sm text-muted-foreground">No active staff accounts.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.staffBalances.map((row) => {
                  const balance = Number(row.balance);
                  return (
                    <li
                      key={row.user_id}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-3 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-semibold">{row.full_name}</p>
                        <p className={`break-words ${CASH_HELPER}`}>
                          {rolesText(row.roles) || "No roles"}
                        </p>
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
      ) : null}
    </div>
  );
}
