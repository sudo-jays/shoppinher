import Link from "next/link";
import {
  Boxes,
  ClipboardCheck,
  ClipboardList,
  Package,
  PlusCircle,
  ScanLine,
  ScrollText,
  Settings,
  ShoppingBag,
  Tags,
  Truck,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { requireWorkingBranch } from "@/lib/auth/session";
import {
  canManageCatalog,
  canManageMaterials,
  canViewAudit,
  hasAdminAccess,
  ROLE_LABELS,
} from "@/lib/domain/access";
import { cn } from "@/lib/utils";

export const instant = false;

interface ModuleLink {
  href: string | null;
  label: string;
  description: string;
  icon: typeof ScanLine;
  accent?: boolean;
}

export default async function StaffHomePage() {
  const { staff } = await requireWorkingBranch();
  const isOwner = canViewAudit(staff.roles);
  const isOrders = hasAdminAccess(staff.roles);
  const isCatalog = canManageCatalog(staff.roles);
  const isMaterials = canManageMaterials(staff.roles);

  const modules: ModuleLink[] = [
    {
      href: "/staff/scan",
      label: "Scan",
      description: "Scan labels, SKUs & order QRs",
      icon: ScanLine,
      accent: true,
    },
    ...(isOrders
      ? [
          {
            href: "/staff/sale",
            label: "New sale",
            description: "Scan & sell take-away",
            icon: ShoppingBag,
            accent: true,
          },
          {
            href: "/staff/orders",
            label: "Today's orders",
            description: "Pickups, deliveries & production",
            icon: ClipboardList,
          },
          {
            href: "/admin/orders/new",
            label: "New order",
            description: "Encode a Facebook/phone order",
            icon: PlusCircle,
          },
          {
            href: "/admin/payments",
            label: "Payments",
            description: "Verify & record payments",
            icon: Wallet,
          },
        ]
      : []),
    ...(isOrders
      ? [
          {
            href: "/admin/pos",
            label: "Desktop POS",
            description: "Full-screen point of sale",
            icon: ShoppingBag,
          },
        ]
      : []),
    ...(isOrders || isCatalog
      ? [
          {
            href: "/admin/products/sku-labels",
            label: "SKU labels",
            description: "Generate generic label batches",
            icon: Tags,
          },
        ]
      : []),
    ...(isMaterials
      ? [
          {
            href: "/admin/materials",
            label: "Materials",
            description: "Stock, ledger & wastage",
            icon: Boxes,
          },
        ]
      : []),
    ...(isCatalog
      ? [
          {
            href: "/admin/products",
            label: "Catalog",
            description: "Products, variants & recipes",
            icon: Package,
          },
        ]
      : []),
    ...(isOwner
      ? [
          {
            href: "/admin/staff",
            label: "Staff",
            description: "Invites, roles & branches",
            icon: Users,
          },
          {
            href: "/admin/audit",
            label: "Audit log",
            description: "Recent tracked changes",
            icon: ScrollText,
          },
          {
            href: "/admin/settings",
            label: "Settings",
            description: "Storefront, rules & payment QRs",
            icon: Settings,
          },
        ]
      : []),
    {
      href: "/staff/production",
      label: "Production",
      description: "Batches, start & mark Ready",
      icon: Package,
    },
    {
      href: "/staff/display",
      label: "Make display",
      description: "Produce & label display pieces",
      icon: Wrench,
    },
    ...(isMaterials
      ? [
          {
            href: "/staff/transfers",
            label: "Transfers",
            description: "Move stock between branches",
            icon: Truck,
          },
        ]
      : []),
    {
      href: null,
      label: "Checklist",
      description: "Opening, during & closing tasks",
      icon: ClipboardCheck,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Hi, {staff.fullName.split(" ")[0]}
          </h1>
          <div className="mt-1 flex flex-wrap gap-1">
            {staff.roles.map((role) => (
              <Badge key={role} variant="secondary">
                {ROLE_LABELS[role]}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {modules.map((module) => {
          const Icon = module.icon;
          const content = (
            <>
              <span
                className={cn(
                  "flex size-11 items-center justify-center rounded-xl",
                  module.accent
                    ? "bg-brand-gradient text-white"
                    : "bg-secondary text-brand-plum",
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="mt-3 block text-base font-semibold leading-tight">
                {module.label}
              </span>
              <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                {module.description}
              </span>
            </>
          );

          if (!module.href) {
            return (
              <div
                key={module.label}
                aria-disabled="true"
                className="min-h-[128px] rounded-2xl border border-border bg-card p-4 opacity-60 lg:min-h-[160px]"
              >
                {content}
                <span className="mt-2 inline-block text-[11px] text-muted-foreground">
                  Coming soon
                </span>
              </div>
            );
          }

          return (
            <Link
              key={module.label}
              href={module.href}
              className="min-h-[128px] rounded-2xl border border-border bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:bg-secondary lg:min-h-[160px] lg:p-5"
            >
              {content}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
