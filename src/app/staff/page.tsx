import Link from "next/link";
import {
  Banknote,
  ClipboardCheck,
  ClipboardList,
  HandCoins,
  Package,
  ScanLine,
  Settings,
  ShoppingBag,
  Truck,
  Wallet,
  Wrench,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { requireWorkingBranch } from "@/lib/auth/session";
import {
  canAccessAdminPortal,
  canManageMaterials,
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
  const isOrders = hasAdminAccess(staff.roles);
  const isMaterials = canManageMaterials(staff.roles);
  const isAdminPortal = canAccessAdminPortal(staff.roles);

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
            label: "Sale",
            description: "Scan & sell take-away or pickup",
            icon: ShoppingBag,
            accent: true,
          },
          {
            href: "/staff/orders",
            label: "Orders",
            description: "Encode, find & manage orders",
            icon: ClipboardList,
          },
          {
            href: "/staff/dispatch",
            label: "Dispatch",
            description: "Assign riders & print delivery forms",
            icon: Truck,
          },
          {
            href: "/staff/payouts",
            label: "Rider payouts",
            description: "Pay rider claim stubs spot or EOD",
            icon: Banknote,
          },
          {
            href: "/staff/payments",
            label: "Payments",
            description: "Verify & record payments",
            icon: Wallet,
          },
        ]
      : []),
    {
      href: "/staff/cash",
      label: isOrders ? "Cash drawer" : "My advances",
      description: isOrders
        ? "Open/close, expenses & cash advances"
        : "Acknowledge advances & see your balance",
      icon: HandCoins,
    },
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
    ...(isAdminPortal
      ? [
          {
            href: "/admin",
            label: "Admin portal",
            description: "Catalog, stock, staff, settings & audit",
            icon: Settings,
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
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
