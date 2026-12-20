"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Boxes,
  ClipboardList,
  LayoutDashboard,
  Package,
  ScrollText,
  Settings,
  ShoppingBag,
  Smartphone,
  Store,
  Users,
  Wallet,
} from "lucide-react";

import {
  canManageCatalog,
  canManageMaterials,
  canViewAudit,
  hasAdminAccess,
  type StaffRole,
} from "@/lib/domain/access";
import { cn } from "@/lib/utils";

export function AdminNav({ roles }: { roles: StaffRole[] }) {
  const pathname = usePathname();
  const isOwner = canViewAudit(roles);
  const isCatalog = canManageCatalog(roles);
  const isMaterials = canManageMaterials(roles);
  const isOrderStaff = hasAdminAccess(roles);

  const items = [
    { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
    ...(isOrderStaff
      ? [
          { href: "/staff/sale", label: "New sale", icon: ShoppingBag, exact: false },
          { href: "/admin/pos", label: "POS", icon: ShoppingBag, exact: false },
          { href: "/admin/orders", label: "Orders", icon: ClipboardList, exact: false },
          { href: "/staff/production", label: "Production", icon: Package, exact: false },
          { href: "/admin/payments", label: "Payments", icon: Wallet, exact: false },
        ]
      : []),
    ...(isCatalog
      ? [{ href: "/admin/products", label: "Catalog", icon: Package, exact: false }]
      : []),
    ...(isMaterials
      ? [{ href: "/admin/materials", label: "Materials", icon: Boxes, exact: false }]
      : []),
    ...(isOwner
      ? [
          { href: "/admin/staff", label: "Staff & access", icon: Users, exact: false },
          { href: "/admin/audit", label: "Audit log", icon: ScrollText, exact: false },
          { href: "/admin/settings", label: "Settings", icon: Settings, exact: false },
        ]
      : []),
    { href: "/staff", label: "Staff portal", icon: Smartphone, exact: false },
    { href: "/", label: "Storefront", icon: Store, exact: true },
  ];

  return (
    <nav aria-label="Back office" className="flex flex-1 flex-col gap-1 px-3 py-4">
      {items.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary/10 text-brand-plum-strong"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
