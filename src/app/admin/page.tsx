import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BarChart3,
  Boxes,
  CalendarDays,
  ClipboardCheck,
  Globe,
  ClipboardList,
  HandCoins,
  Package,
  ScrollText,
  Settings,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdminPortal, requireWorkingBranch } from "@/lib/auth/session";
import { loadDashboardData } from "@/lib/dashboard/data";
import { getManilaToday } from "@/lib/db/manila";
import {
  canManageChecklists,
  canManageMaterials,
  canViewAudit,
} from "@/lib/domain/access";
import { formatPeso, formatPercent } from "@/lib/domain/costing";
import { formatManilaDate } from "@/lib/domain/format";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/lib/domain/statusGates";
import { cn } from "@/lib/utils";

export const instant = false;

type Tone = "default" | "warning" | "danger" | "success";

const TONE_TEXT: Record<Tone, string> = {
  default: "text-foreground",
  warning: "text-warning",
  danger: "text-destructive",
  success: "text-success",
};

function StatCard({
  href,
  label,
  value,
  detail,
  icon: Icon,
  tone = "default",
  children,
}: {
  href?: string;
  label: string;
  value: string;
  detail?: string;
  icon: typeof Wallet;
  tone?: Tone;
  children?: React.ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-xs font-medium text-muted-foreground">{label}</p>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-brand-plum">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <p
        className={cn(
          "mt-1 break-words font-heading text-xl font-semibold tracking-tight",
          TONE_TEXT[tone],
        )}
      >
        {value}
      </p>
      {detail ? (
        <p className="mt-0.5 break-words text-xs text-muted-foreground">{detail}</p>
      ) : null}
      {children}
    </>
  );
  const base = "min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm";
  if (href) {
    return (
      <Link
        href={href}
        className={cn(
          base,
          "flex min-h-11 flex-col transition-all hover:-translate-y-0.5 hover:shadow-md",
        )}
      >
        {body}
      </Link>
    );
  }
  return <div className={base}>{body}</div>;
}

export default async function AdminHomePage() {
  const staff = await requireAdminPortal();
  const { branch } = await requireWorkingBranch();
  const isOwner = canViewAudit(staff.roles);
  const isMaterials = canManageMaterials(staff.roles);
  const isChecklists = canManageChecklists(staff.roles);

  const ownerBranchIds = staff.branches.filter((b) => b.isActive).map((b) => b.id);
  const today = await getManilaToday();
  const dashboard = await loadDashboardData({
    branchId: branch.id,
    today,
    isOwner,
    ownerBranchIds,
  });

  const verificationTotal = dashboard.awaitingPayments + dashboard.awaitingRemittances;
  const checklistHref = isOwner
    ? `/admin/checklists/board?branch=${branch.id}&date=${today}`
    : "/admin/checklists";

  const modules = [
    {
      href: "/admin/reports",
      label: "Reports & analytics",
      description: "Sales for a date range, profit margins, top products & CSV export",
      icon: BarChart3,
      show: isOwner,
    },
    {
      href: "/admin/storefront",
      label: "Storefront",
      description: "Publish the shop, online ordering, hero, featured products, FAQs, policies & email templates",
      icon: Globe,
      show: isOwner,
    },
    {
      href: "/admin/products",
      label: "Catalog",
      description: "Categories, products, variants, recipes & images",
      icon: Package,
      show: isOwner,
    },
    {
      href: "/admin/materials",
      label: "Materials",
      description: "Material master, opening stock, ledger & low stock",
      icon: Boxes,
      show: isMaterials,
    },
    {
      href: "/admin/purchases",
      label: "Purchases & restock",
      description: "Record stock purchases, moving-average cost & materials forecast",
      icon: ShoppingCart,
      show: isMaterials,
    },
    {
      href: "/admin/riders",
      label: "Riders",
      description: "Rider registry, plates, default fees & photos",
      icon: Truck,
      show: isOwner,
    },
    {
      href: "/admin/capacity",
      label: "Slot capacity",
      description: "Optional max orders per branch, date and time slot",
      icon: CalendarDays,
      show: isOwner,
    },
    {
      href: "/admin/checklists",
      label: "Checklists",
      description: "Daily checklist templates, items & auto rules",
      icon: ClipboardCheck,
      show: isChecklists,
    },
    {
      href: "/admin/staff",
      label: "Staff & access",
      description: "Invites, roles, branches & activation",
      icon: Users,
      show: isOwner,
    },
    {
      href: "/admin/settings",
      label: "Settings",
      description: "Payment QR images, delivery presets & business rules",
      icon: Settings,
      show: isOwner,
    },
    {
      href: "/admin/audit",
      label: "Audit log",
      description: "Tracked inserts, updates & deletes",
      icon: ScrollText,
      show: isOwner,
    },
  ].filter((item) => item.show);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Admin portal
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — daily dashboard and administrative tasks. Daily
          operations live in the{" "}
          <Link href="/staff" className="text-brand-plum underline-offset-4 hover:underline">
            staff portal
          </Link>
          .
        </p>
      </div>

      {dashboard.advances.ownerOverdueCount > 0 ? (
        <Link
          href="/staff/cash/advance"
          className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive shadow-sm transition-colors hover:bg-destructive/10"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block font-semibold">
              {dashboard.advances.ownerOverdueCount} cash advance
              {dashboard.advances.ownerOverdueCount === 1 ? "" : "s"} unacknowledged for more than
              24 hours
            </span>
            <span className="block text-xs">
              Open Cash advances to review and follow up across your branches.
            </span>
          </span>
        </Link>
      ) : null}

      <section aria-label="Branch dashboard" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-semibold tracking-tight lg:text-xl">
              Today at {branch.code}
            </h2>
            <p className="text-xs text-muted-foreground">
              {formatManilaDate(today)} · Operational snapshot for the working branch.
            </p>
          </div>
          <Link
            href="/staff/orders"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold hover:bg-secondary"
          >
            <ClipboardList className="size-4 text-brand-plum" aria-hidden="true" />
            Open orders
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {isOwner && dashboard.todaySales ? (
            <StatCard
              href={`/admin/reports?preset=today&branch=${branch.id}`}
              label="Today's net sales"
              value={formatPeso(dashboard.todaySales.netSales)}
              detail={`${dashboard.todaySales.orderCount} completed order${
                dashboard.todaySales.orderCount === 1 ? "" : "s"
              } · Gross profit ${formatPeso(dashboard.todaySales.grossProfit)}`}
              icon={BarChart3}
              tone={dashboard.todaySales.netSales > 0 ? "success" : "default"}
            />
          ) : null}
          <StatCard
            href="/staff/payments"
            label="Awaiting verification"
            value={String(verificationTotal)}
            detail={`${dashboard.awaitingPayments} payment${
              dashboard.awaitingPayments === 1 ? "" : "s"
            } · ${dashboard.awaitingRemittances} rider remittance${
              dashboard.awaitingRemittances === 1 ? "" : "s"
            }`}
            icon={Wallet}
            tone={verificationTotal > 0 ? "warning" : "default"}
          />
          <StatCard
            href="/staff/orders?status=open&fulfillment=delivery"
            label="Delivery fees pending"
            value={String(dashboard.deliveryFeesPending)}
            detail="Delivery orders waiting for the customer fee"
            icon={Truck}
            tone={dashboard.deliveryFeesPending > 0 ? "warning" : "default"}
          />
          <StatCard
            href="/staff/orders?status=open"
            label="Balance due"
            value={formatPeso(dashboard.balanceDue.amount)}
            detail={`${dashboard.balanceDue.count} order${
              dashboard.balanceDue.count === 1 ? "" : "s"
            } with an unpaid balance`}
            icon={Banknote}
            tone={dashboard.balanceDue.amount > 0 ? "warning" : "default"}
          />
          <StatCard
            href="/admin/materials"
            label="Low stock"
            value={String(dashboard.lowStockCount)}
            detail="Active materials at or below reorder level"
            icon={Boxes}
            tone={dashboard.lowStockCount > 0 ? "danger" : "default"}
          />
          <StatCard
            href="/staff/payouts"
            label="Unpaid riders"
            value={formatPeso(dashboard.unpaidRiders.amount)}
            detail={`${dashboard.unpaidRiders.deliveryCount} ${
              dashboard.unpaidRiders.deliveryCount === 1 ? "delivery" : "deliveries"
            } · ${dashboard.unpaidRiders.riderCount} rider${
              dashboard.unpaidRiders.riderCount === 1 ? "" : "s"
            }`}
            icon={Truck}
            tone={dashboard.unpaidRiders.amount > 0 ? "warning" : "default"}
          />
          <StatCard
            href="/staff/cash/advance"
            label="Unacknowledged advances"
            value={String(dashboard.advances.pendingCount)}
            detail={
              dashboard.advances.overdueCount > 0
                ? `${dashboard.advances.overdueCount} older than 24 hours`
                : "None older than 24 hours"
            }
            icon={HandCoins}
            tone={
              dashboard.advances.overdueCount > 0
                ? "danger"
                : dashboard.advances.pendingCount > 0
                  ? "warning"
                  : "default"
            }
          />
          <StatCard
            href={isOwner ? "/admin/audit" : undefined}
            label="Gate overrides today"
            value={String(dashboard.gateOverridesToday)}
            detail="Orders that proceeded with a logged reason"
            icon={ScrollText}
            tone={dashboard.gateOverridesToday > 0 ? "warning" : "default"}
          />
          <StatCard
            href={checklistHref}
            label="Checklist completion"
            value={
              dashboard.checklists.totalItems > 0
                ? formatPercent(dashboard.checklists.completedPct)
                : "—"
            }
            detail={
              dashboard.checklists.totalItems > 0
                ? `${dashboard.checklists.checkedItems}/${dashboard.checklists.totalItems} items · ${dashboard.checklists.staffWithRuns}/${dashboard.checklists.staffTotal} staff started`
                : `${dashboard.checklists.staffWithRuns}/${dashboard.checklists.staffTotal} staff started today`
            }
            icon={ClipboardCheck}
            tone={
              dashboard.checklists.totalItems > 0 && dashboard.checklists.completedPct >= 100
                ? "success"
                : "default"
            }
          >
            {dashboard.checklists.totalItems > 0 ? (
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(dashboard.checklists.completedPct)}
              >
                <div
                  className="h-full rounded-full bg-primary"
                  style={{
                    width: `${Math.min(Math.max(dashboard.checklists.completedPct, 0), 100)}%`,
                  }}
                />
              </div>
            ) : null}
          </StatCard>
        </div>

        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="text-base">
                Orders by status ({dashboard.activeOrderCount} active)
              </CardTitle>
              <CardDescription>Open orders in the pipeline for {branch.code}.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
                {dashboard.orderStatusCounts.map((row) => (
                  <li key={row.status} className="min-w-0">
                    <Link
                      href={`/staff/orders?status=${encodeURIComponent(row.status)}`}
                      className="flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm hover:bg-secondary"
                    >
                      <span className="min-w-0 break-words text-xs font-medium text-muted-foreground">
                        {ORDER_STATUS_LABELS[row.status as OrderStatus] ?? row.status}
                      </span>
                      <span className="shrink-0 font-heading text-base font-semibold">
                        {row.count}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="text-base">
                Today&apos;s pickups &amp; deliveries by batch
              </CardTitle>
              <CardDescription>
                {formatManilaDate(today)} · {dashboard.todayPickupCount}{" "}
                {dashboard.todayPickupCount === 1 ? "pickup" : "pickups"} ·{" "}
                {dashboard.todayDeliveryCount}{" "}
                {dashboard.todayDeliveryCount === 1 ? "delivery" : "deliveries"}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {dashboard.todayBatches.length === 0 ? (
                <p className="rounded-2xl border border-border bg-background p-3 text-sm text-muted-foreground">
                  No pickups or deliveries scheduled for today.
                </p>
              ) : (
                <ul className="flex min-w-0 flex-col gap-2">
                  {dashboard.todayBatches.map((batch) => (
                    <li
                      key={batch.slotId ?? "no-batch"}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: batch.colorHex }}
                        />
                        <span className="min-w-0 break-words font-semibold">
                          {batch.letter ? `${batch.letter} · ${batch.label}` : batch.label}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary">Pickups {batch.pickups}</Badge>
                        <Badge variant="secondary">Deliveries {batch.deliveries}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                href={`/staff/dispatch?view=day&date=${today}`}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold text-brand-plum hover:bg-secondary"
              >
                Open dispatch board
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-label="Admin modules" className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-semibold tracking-tight lg:text-xl">
          Admin modules
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((module) => {
            const Icon = module.icon;
            return (
              <Link
                key={module.href}
                href={module.href}
                className="rounded-2xl border border-border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-secondary text-brand-plum">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <p className="mt-3 text-base font-semibold">{module.label}</p>
                <p className="mt-1 text-sm text-muted-foreground">{module.description}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Store className="size-4 text-brand-plum" aria-hidden="true" />
            Operational work
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Scanning, sale/POS, orders, payments, production, display units and transfers are in the
          staff portal — the single operational workspace for every role.
        </CardContent>
      </Card>
    </div>
  );
}
