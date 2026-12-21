"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/staff", label: "Home", match: (p: string) => p === "/staff" },
  { href: "/staff/scan", label: "Scan", match: (p: string) => p.startsWith("/staff/scan") },
  { href: "/staff/sale", label: "Sale", match: (p: string) => p.startsWith("/staff/sale"), sellOnly: true },
  { href: "/staff/orders", label: "Orders", match: (p: string) => p.startsWith("/staff/orders"), sellOnly: true },
  { href: "/staff/dispatch", label: "Dispatch", match: (p: string) => p.startsWith("/staff/dispatch"), sellOnly: true },
  { href: "/staff/payouts", label: "Rider payouts", match: (p: string) => p.startsWith("/staff/payouts"), sellOnly: true },
  { href: "/staff/payments", label: "Payments", match: (p: string) => p.startsWith("/staff/payments"), sellOnly: true },
  { href: "/staff/cash", label: "Cash", match: (p: string) => p.startsWith("/staff/cash") },
  { href: "/staff/checklist", label: "Checklist", match: (p: string) => p.startsWith("/staff/checklist") },
  { href: "/staff/production", label: "Production", match: (p: string) => p.startsWith("/staff/production") },
  { href: "/staff/display", label: "Stock & labels", match: (p: string) => p.startsWith("/staff/display") },
  { href: "/staff/transfers", label: "Transfers", match: (p: string) => p.startsWith("/staff/transfers"), transferOnly: true },
];

export function StaffDesktopNav({
  canSell,
  canTransfer,
}: {
  canSell: boolean;
  canTransfer: boolean;
}) {
  const pathname = usePathname();
  const visible = ITEMS.filter((item) => {
    if ("sellOnly" in item && item.sellOnly) return canSell;
    if ("transferOnly" in item && item.transferOnly) return canTransfer;
    return true;
  });

  return (
    <div className="hidden border-b border-border bg-background lg:block">
      <nav
        aria-label="Staff portal sections"
        className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-6 py-2"
      >
        {visible.map((item) => {
          const active = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors",
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-foreground/70 hover:bg-secondary hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
        {canSell ? (
          <Link
            href="/admin"
            className="ml-auto inline-flex items-center rounded-lg border border-border bg-background px-3.5 py-2 text-sm font-semibold text-brand-plum-strong hover:bg-secondary"
          >
            Admin portal →
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
