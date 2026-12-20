"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Home, LayoutDashboard, Package, ScanLine, ShoppingBag } from "lucide-react";

import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Home;
  match: (pathname: string) => boolean;
}

export function PortalBottomNav({
  canAdmin,
  canSell,
}: {
  canAdmin: boolean;
  canSell: boolean;
}) {
  const pathname = usePathname();

  const items: NavItem[] = [
    {
      href: "/staff",
      label: "Home",
      icon: Home,
      match: (p) => p === "/staff",
    },
    {
      href: "/staff/scan",
      label: "Scan",
      icon: ScanLine,
      match: (p) => p === "/staff/scan" || p.startsWith("/q/"),
    },
    ...(canSell
      ? [
          {
            href: "/staff/sale",
            label: "Sale",
            icon: ShoppingBag,
            match: (p: string) => p.startsWith("/staff/sale") || p.startsWith("/admin/pos"),
          },
          {
            href: "/staff/orders",
            label: "Orders",
            icon: ClipboardList,
            match: (p: string) =>
              p.startsWith("/staff/orders") || p.startsWith("/admin/orders") || p.startsWith("/admin/production"),
          },
        ]
      : []),
    {
      href: "/staff/production",
      label: "Produce",
      icon: Package,
      match: (p) => p.startsWith("/staff/production"),
    },
    ...(canAdmin
      ? [
          {
            href: "/admin",
            label: "Back office",
            icon: LayoutDashboard,
            match: (p: string) =>
              p.startsWith("/admin") &&
              !p.startsWith("/admin/orders") &&
              !p.startsWith("/admin/production") &&
              !p.startsWith("/admin/pos"),
          },
        ]
      : []),
  ];

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden print:hidden"
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around px-1">
        {items.map((item) => {
          const active = item.match(pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10.5px]",
                active ? "font-semibold text-brand-plum" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
