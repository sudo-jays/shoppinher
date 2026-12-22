"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Banknote, History, Home, Package, ScanLine } from "lucide-react";

import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/rider/home", label: "Home", icon: Home, match: (p: string) => p === "/rider/home" || p === "/rider" },
  {
    href: "/rider/deliveries",
    label: "Deliveries",
    icon: Package,
    match: (p: string) => p.startsWith("/rider/deliveries"),
  },
  { href: "/rider/scan", label: "Scan", icon: ScanLine, match: (p: string) => p.startsWith("/rider/scan") },
  { href: "/rider/remit", label: "Remit", icon: Banknote, match: (p: string) => p.startsWith("/rider/remit") },
  { href: "/rider/history", label: "History", icon: History, match: (p: string) => p.startsWith("/rider/history") },
];

export function RiderBottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Rider portal"
      className="fixed inset-x-0 bottom-0 z-40 w-full border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-4px_16px_rgba(26,20,24,0.08)] backdrop-blur print:hidden"
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around gap-1 px-2 py-1.5">
        {ITEMS.map((item) => {
          const active = item.match(pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-medium transition-colors",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-foreground/65 hover:bg-secondary hover:text-foreground",
              )}
            >
              {active ? (
                <span aria-hidden="true" className="absolute top-0 h-1 w-7 rounded-full bg-primary" />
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
