"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Boxes,
  CalendarDays,
  ClipboardCheck,
  LayoutDashboard,
  Package,
  ScrollText,
  Settings,
  ShoppingCart,
  Store,
  Tags,
  Truck,
  Users,
} from "lucide-react";

import {
  canManageChecklists,
  canManageMaterials,
  canViewAudit,
  type StaffRole,
} from "@/lib/domain/access";
import { cn } from "@/lib/utils";

export function AdminNav({
  roles,
  variant = "sidebar",
}: {
  roles: StaffRole[];
  variant?: "sidebar" | "bar";
}) {
  const pathname = usePathname();
  const isOwner = canViewAudit(roles);
  const isMaterials = canManageMaterials(roles);
  const isChecklists = canManageChecklists(roles);

  const items = [
    { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true, show: true },
    { href: "/admin/reports", label: "Reports", icon: BarChart3, exact: false, show: isOwner },
    { href: "/admin/products", label: "Catalog", icon: Package, exact: false, show: isOwner },
    {
      href: "/admin/products/sku-labels",
      label: "SKU labels",
      icon: Tags,
      exact: false,
      show: isOwner || isMaterials,
    },
    { href: "/admin/materials", label: "Materials", icon: Boxes, exact: false, show: isMaterials },
    {
      href: "/admin/purchases",
      label: "Purchases",
      icon: ShoppingCart,
      exact: false,
      show: isMaterials,
    },
    { href: "/admin/riders", label: "Riders", icon: Truck, exact: false, show: isOwner },
    {
      href: "/admin/capacity",
      label: "Capacity",
      icon: CalendarDays,
      exact: false,
      show: isOwner,
    },
    {
      href: "/admin/checklists",
      label: "Checklists",
      icon: ClipboardCheck,
      exact: false,
      show: isChecklists,
    },
    { href: "/admin/staff", label: "Staff & access", icon: Users, exact: false, show: isOwner },
    { href: "/admin/settings", label: "Settings", icon: Settings, exact: false, show: isOwner },
    { href: "/admin/audit", label: "Audit log", icon: ScrollText, exact: false, show: isOwner },
  ].filter((item) => item.show);

  const base =
    variant === "sidebar"
      ? "flex flex-col gap-1 px-3 py-4"
      : "flex items-center gap-1 overflow-x-auto px-3 py-1.5";

  return (
    <nav aria-label="Admin portal" className={base}>
      {items.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors",
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-foreground/70 hover:bg-secondary hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
      {variant === "sidebar" ? (
        <>
          <div className="my-2 border-t border-border" />
          <Link
            href="/staff"
            className="flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <Store className="size-4" aria-hidden="true" />
            Staff portal
          </Link>
        </>
      ) : null}
    </nav>
  );
}
