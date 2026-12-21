import Link from "next/link";
import {
  AlertTriangle,
  Banknote,
  ChevronRight,
  HandCoins,
  History,
  Receipt,
  Wallet,
} from "lucide-react";

import { BackButton } from "@/components/back-button";
import { Card, CardContent } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { loadCashHubData } from "@/lib/cash/data";
import { cn } from "@/lib/utils";
import { canViewAudit, hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

interface CashAction {
  href: string;
  label: string;
  description: string;
  icon: typeof Wallet;
  accent?: boolean;
}

export default async function StaffCashHomePage() {
  const { staff, branch } = await requireWorkingBranch();
  const canManage = hasAdminAccess(staff.roles);
  const isOwner = canViewAudit(staff.roles);
  const data = await loadCashHubData(staff, branch);

  const openSession = data.openSession;
  const lastClosed = data.lastClosedSession;

  const actions: CashAction[] = canManage
    ? [
        openSession
          ? {
              href: "/staff/cash/drawer",
              label: "Count & close drawer",
              description: "Count cash and close the session",
              icon: Wallet,
              accent: true,
            }
          : {
              href: "/staff/cash/drawer",
              label: "Open cash drawer",
              description: "Count starting cash to begin",
              icon: Wallet,
              accent: true,
            },
        {
          href: "/staff/cash/expense",
          label: "Record expense",
          description: "Quick expense with optional receipt photo",
          icon: Receipt,
        },
        {
          href: "/staff/cash/advance",
          label: "Cash advances",
          description: openSession
            ? "Owner takes/adds cash or staff borrows/pays back"
            : "Open the drawer first",
          icon: Banknote,
        },
        {
          href: "/staff/cash/my-advances",
          label: "My advances",
          description:
            data.pendingCount > 0
              ? `${data.pendingCount} waiting for acknowledgement`
              : `Balance ${formatPeso(data.myBalance)}`,
          icon: HandCoins,
        },
        {
          href: "/staff/cash/history",
          label: "History",
          description: "Past drawer sessions, variances & staff balances",
          icon: History,
        },
      ]
    : [
        {
          href: "/staff/cash/my-advances",
          label: "My advances",
          description:
            data.pendingCount > 0
              ? `${data.pendingCount} waiting for acknowledgement`
              : "Your balance & recent entries",
          icon: HandCoins,
          accent: true,
        },
      ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff" label="Home" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Cash
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} —{" "}
          {canManage
            ? "open or close the cash drawer, record expenses and manage cash advances."
            : "acknowledge cash entries where you are the counter-party and see your balance."}
        </p>
      </div>

      {isOwner && data.ownerOverdueCount > 0 ? (
        <Link
          href="/staff/cash/advance"
          className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive shadow-sm transition-colors hover:bg-destructive/10"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block font-semibold">
              {data.ownerOverdueCount} cash advance
              {data.ownerOverdueCount === 1 ? "" : "s"} unacknowledged for more than 24 hours
            </span>
            <span className="block text-xs">
              Open Cash advances (switch working branch if needed) to review and follow up.
            </span>
          </span>
        </Link>
      ) : null}

      <section aria-label="Cash at a glance" className="grid gap-3 sm:grid-cols-2">
        {canManage ? (
          <Card className="min-w-0">
            <CardContent className="flex min-w-0 flex-col gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">Cash drawer</p>
              <p
                className={cn(
                  "font-heading text-2xl font-semibold tracking-tight",
                  openSession ? "text-success" : "text-foreground",
                )}
              >
                {openSession ? "Open" : "Closed"}
              </p>
              {openSession ? (
                <>
                  <p className="break-words text-sm font-medium">
                    Expected cash: {formatPeso(Number(openSession.expected_cash))}
                  </p>
                  <p className="break-words text-xs text-muted-foreground">
                    Opened {formatManilaDateTime(openSession.opened_at)} by{" "}
                    {openSession.opened_by_name ?? "staff"}
                  </p>
                </>
              ) : (
                <p className="break-words text-xs text-muted-foreground">
                  {lastClosed
                    ? `Last closed ${
                        lastClosed.closed_at
                          ? formatManilaDateTime(lastClosed.closed_at)
                          : "earlier"
                      } · counted ${formatPeso(Number(lastClosed.counted_cash ?? 0))}`
                    : "No cash drawer session yet for this branch."}
                </p>
              )}
            </CardContent>
          </Card>
        ) : null}

        <Card className="min-w-0">
          <CardContent className="flex min-w-0 flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              {canManage ? "My advances" : "Waiting for my acknowledgement"}
            </p>
            <p
              className={cn(
                "font-heading text-2xl font-semibold tracking-tight",
                data.pendingCount > 0 ? "text-warning" : "text-foreground",
              )}
            >
              {canManage
                ? data.pendingCount > 0
                  ? `${data.pendingCount} waiting`
                  : "Up to date"
                : data.pendingCount > 0
                  ? `${data.pendingCount} waiting`
                  : "None"}
            </p>
            <p className="break-words text-sm font-medium">
              {canManage
                ? `Your advance balance: ${formatPeso(data.myBalance)}`
                : `My advance balance: ${formatPeso(data.myBalance)}`}
            </p>
            <p className="break-words text-xs text-muted-foreground">
              {data.pendingCount > 0
                ? "Acknowledge or dispute entries where you are the counter-party."
                : "Staff advances minus repayments, excluding voided entries."}
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="min-w-0">
        <h2 className="text-base font-semibold">What do you need to do?</h2>
        <div className="mt-2 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4 lg:gap-4">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="group flex min-h-[128px] min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md lg:min-h-[150px]"
              >
                <span
                  className={cn(
                    "flex size-11 items-center justify-center rounded-xl",
                    action.accent
                      ? "bg-brand-gradient text-white"
                      : "bg-secondary text-brand-plum",
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="mt-3 flex min-w-0 items-start gap-1 text-base font-semibold leading-tight">
                  <span className="min-w-0 break-words">{action.label}</span>
                  <ChevronRight
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
                <span className="mt-0.5 block break-words text-xs leading-snug text-muted-foreground">
                  {action.description}
                </span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
