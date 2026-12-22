"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, HandCoins, Home, Package, ScanLine, ShoppingBag } from "lucide-react";

import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Home;
  match: (pathname: string) => boolean;
}

/** Bottom tab bar for phones; desktop uses StaffDesktopNav. */
export function PortalBottomNav({ canSell }: { canSell: boolean }) {
  const pathname = usePathname();

  const items: NavItem[] = [
    { href: "/staff", label: "Home", icon: Home, match: (p) => p === "/staff" },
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
            match: (p: string) => p.startsWith("/staff/sale"),
          },
          {
            href: "/staff/orders",
            label: "Orders",
            icon: ClipboardList,
            match: (p: string) => p.startsWith("/staff/orders") || p.startsWith("/staff/payments"),
          },
        ]
      : []),
    {
      href: "/staff/cash",
      label: canSell ? "Cash" : "Advances",
      icon: HandCoins,
      match: (p) => p.startsWith("/staff/cash"),
    },
    {
      href: "/staff/production",
      label: "Produce",
      icon: Package,
      match: (p) =>
        p.startsWith("/staff/production") ||
        p.startsWith("/staff/display") ||
        p.startsWith("/staff/transfers"),
    },
  ];

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 w-full border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-4px_16px_rgba(26,20,24,0.08)] backdrop-blur lg:hidden print:hidden"
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around gap-1 px-2 py-1.5">
        {items.map((item) => {
          const active = item.match(pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-medium transition-colors",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-foreground/65 hover:bg-secondary hover:text-foreground",
              )}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-1 w-7 rounded-full bg-primary"
                />
              ) : null}
              <Icon className={cn("size-5", active && "stroke-[2.5]")} aria-hidden="true" />
              <span className={cn("truncate", active && "font-semibold")}>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
