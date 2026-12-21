import { notFound, redirect } from "next/navigation";
import { ArrowDownCircle, ArrowUpCircle, Wallet } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { CASH_HELPER, signedPeso } from "@/components/cash/styles";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { loadCashSessionReport } from "@/lib/cash/data";
import { hasAdminAccess } from "@/lib/domain/access";
import {
  computeCashVariance,
  computeExpectedCash,
  describeCashMovement,
  movementTypeLabel,
  summarizeCashMovements,
} from "@/lib/domain/cash";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CashSessionReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff/cash");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  const data = await loadCashSessionReport(branch.id, id);
  if (!data) notFound();
  const { session, movements } = data;

  const openingCash = Number(session.opening_cash ?? 0);
  const summary = summarizeCashMovements(movements);
  const expectedCash =
    session.status === "closed" && session.expected_cash != null
      ? Number(session.expected_cash)
      : computeExpectedCash(openingCash, movements);
  const countedCash = session.counted_cash != null ? Number(session.counted_cash) : null;
  const variance =
    session.status === "closed"
      ? session.variance != null
        ? Number(session.variance)
        : countedCash != null
          ? computeCashVariance(countedCash, expectedCash)
          : null
      : null;
  const varianceTone =
    variance == null
      ? "text-muted-foreground"
      : variance === 0
        ? "text-success"
        : variance < 0
          ? "text-destructive"
          : "text-warning";

  const cashInGroups = summary.groups.filter((group) => group.cashIn > 0);
  const cashOutGroups = summary.groups.filter((group) => group.cashOut > 0);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff/cash/history" label="Cash history" />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
            Cash session report
          </h1>
          <Badge
            variant="secondary"
            className={
              session.status === "open"
                ? "bg-success/10 text-success"
                : "bg-secondary text-muted-foreground"
            }
          >
            {session.status === "open" ? "Open" : "Closed"}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — opened {formatManilaDateTime(session.opened_at)} by{" "}
          {session.opened_by_name ?? "staff"}
          {session.closed_at
            ? ` · closed ${formatManilaDateTime(session.closed_at)} by ${
                session.closed_by_name ?? "staff"
              }`
            : ""}
        </p>
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="size-4 text-brand-plum" aria-hidden="true" />
            Cash summary
          </CardTitle>
          <CardDescription>
            Opening plus all cash movements in this session, grouped by type.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-border bg-background p-3 sm:flex-col sm:items-start">
              <dt className="text-xs font-medium text-muted-foreground">Starting cash</dt>
              <dd className="min-w-0 break-words font-heading text-lg font-semibold">
                {formatPeso(openingCash)}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-border bg-background p-3 sm:flex-col sm:items-start">
              <dt className="text-xs font-medium text-muted-foreground">Cash in</dt>
              <dd className="min-w-0 break-words font-heading text-lg font-semibold text-success">
                {signedPeso(summary.totalIn)}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-border bg-background p-3 sm:flex-col sm:items-start">
              <dt className="text-xs font-medium text-muted-foreground">Cash out</dt>
              <dd className="min-w-0 break-words font-heading text-lg font-semibold">
                {summary.totalOut === 0 ? formatPeso(0) : `−${formatPeso(summary.totalOut)}`}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-primary/5 p-3 sm:flex-col sm:items-start">
              <dt className="text-xs font-medium text-brand-plum-strong">Expected cash</dt>
              <dd className="min-w-0 break-words font-heading text-lg font-semibold text-brand-plum-strong">
                {formatPeso(expectedCash)}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-border bg-background p-3 sm:flex-col sm:items-start">
              <dt className="text-xs font-medium text-muted-foreground">Counted at closing</dt>
              <dd className="min-w-0 break-words font-heading text-lg font-semibold">
                {countedCash == null ? "—" : formatPeso(countedCash)}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-border bg-background p-3 sm:flex-col sm:items-start">
              <dt className="text-xs font-medium text-muted-foreground">Variance</dt>
              <dd className={`min-w-0 break-words font-heading text-lg font-semibold ${varianceTone}`}>
                {variance == null ? "—" : signedPeso(variance)}
              </dd>
            </div>
          </dl>
          {session.variance_note ? (
            <p className={`mt-3 break-words ${CASH_HELPER}`}>
              Variance note: {session.variance_note}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ArrowDownCircle className="size-4 text-success" aria-hidden="true" />
              Cash in by type
            </CardTitle>
            <CardDescription>Positive cash movements into the drawer.</CardDescription>
          </CardHeader>
          <CardContent>
            {cashInGroups.length === 0 ? (
              <p className="rounded-2xl border border-border bg-background p-3 text-sm text-muted-foreground">
                No cash-in movements in this session.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cashInGroups.map((group) => (
                  <li
                    key={group.type}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{group.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {group.count} movement{group.count === 1 ? "" : "s"}
                      </p>
                    </div>
                    <p className="shrink-0 font-heading font-semibold text-success">
                      +{formatPeso(group.cashIn)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ArrowUpCircle className="size-4 text-destructive" aria-hidden="true" />
              Cash out by type
            </CardTitle>
            <CardDescription>Cash paid out of the drawer.</CardDescription>
          </CardHeader>
          <CardContent>
            {cashOutGroups.length === 0 ? (
              <p className="rounded-2xl border border-border bg-background p-3 text-sm text-muted-foreground">
                No cash-out movements in this session.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cashOutGroups.map((group) => (
                  <li
                    key={group.type}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{group.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {group.count} movement{group.count === 1 ? "" : "s"}
                      </p>
                    </div>
                    <p className="shrink-0 font-heading font-semibold text-destructive">
                      −{formatPeso(group.cashOut)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">
            Cash movements ({movements.length})
          </CardTitle>
          <CardDescription>Every cash movement recorded in this session.</CardDescription>
        </CardHeader>
        <CardContent>
          {movements.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
              No cash movements were recorded in this session.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {movements.map((movement) => {
                const amount = Number(movement.amount);
                const description = describeCashMovement(movement);
                return (
                  <li
                    key={movement.id}
                    className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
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
        </CardContent>
      </Card>
    </div>
  );
}
