"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/staff", label: "Home", match: (p: string) => p === "/staff" },
  { href: "/staff/scan", label: "Scan", match: (p: string) => p.startsWith("/staff/scan") },
  { href: "/staff/sale", label: "New sale", match: (p: string) => p.startsWith("/staff/sale"), adminOnly: true },
  { href: "/staff/orders", label: "Orders", match: (p: string) => p.startsWith("/staff/orders"), adminOnly: true },
  { href: "/staff/production", label: "Production", match: (p: string) => p.startsWith("/staff/production") },
  { href: "/staff/transfers", label: "Transfers", match: (p: string) => p.startsWith("/staff/transfers") },
];

export function StaffDesktopNav({
  canAdmin,
  canTransfer,
}: {
  canAdmin: boolean;
  canTransfer: boolean;
}) {
  const pathname = usePathname();
  const visible = ITEMS.filter((item) => {
    if ("adminOnly" in item && item.adminOnly) return canAdmin;
    if (item.href === "/staff/transfers") return canTransfer;
    return true;
  });

  return (
    <div className="hidden border-b border-border bg-background lg:block">
      <nav
        aria-label="Staff portal sections"
        className="mx-auto flex max-w-6xl items-center gap-1 px-6 py-2"
      >
        {visible.map((item) => {
          const active = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "bg-primary/10 text-brand-plum-strong"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
        {canAdmin ? (
          <Link
            href="/admin"
            className="ml-auto rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            Back office →
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
