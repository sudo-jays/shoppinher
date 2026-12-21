import Link from "next/link";
import {
  BarChart3,
  Boxes,
  Package,
  ScrollText,
  Settings,
  Store,
  Tags,
  Truck,
  Users,
} from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdminPortal, requireWorkingBranch } from "@/lib/auth/session";
import { canManageMaterials, canViewAudit } from "@/lib/domain/access";

export const instant = false;

export default async function AdminHomePage() {
  const staff = await requireAdminPortal();
  const { branch } = await requireWorkingBranch();
  const isOwner = canViewAudit(staff.roles);
  const isMaterials = canManageMaterials(staff.roles);

  const modules = [
    {
      href: "/admin/reports",
      label: "Reports & analytics",
      description: "Sales for a date range, profit margins, top products & CSV export",
      icon: BarChart3,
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
      href: "/admin/products/sku-labels",
      label: "SKU labels",
      description: "Generate generic tracked label batches & printing",
      icon: Tags,
      show: isOwner || isMaterials,
    },
    {
      href: "/admin/materials",
      label: "Materials",
      description: "Material master, opening stock, ledger & low stock",
      icon: Boxes,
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
      href: "/admin/staff",
      label: "Staff & access",
      description: "Invites, roles, branches & activation",
      icon: Users,
      show: isOwner,
    },
    {
      href: "/admin/settings",
      label: "Settings",
      description: "Storefront mode, payment QR images, delivery presets & rules",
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
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Admin portal
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Administrative tasks for {branch.code} · {branch.name}. Daily operations live in the{" "}
          <Link href="/staff" className="text-brand-plum underline-offset-4 hover:underline">
            staff portal
          </Link>
          .
        </p>
      </div>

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
