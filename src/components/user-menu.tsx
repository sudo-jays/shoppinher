"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, MapPin, Store, UserRound } from "lucide-react";

import { logoutAction } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";

export function UserMenu({
  staffName,
  staffEmail,
  branchCode,
  branchName,
  canAdmin,
  inAdmin,
}: {
  staffName: string;
  staffEmail: string;
  branchCode: string;
  branchName?: string;
  canAdmin: boolean;
  inAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const initials = staffName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-full border border-border bg-background px-2.5 text-sm font-medium transition-colors hover:bg-muted",
          open && "bg-muted",
        )}
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-brand-gradient text-[11px] font-semibold text-white">
          {initials || <UserRound className="size-4" aria-hidden="true" />}
        </span>
        <span className="hidden max-w-[140px] truncate sm:inline">{staffName}</span>
        <ChevronDown
          className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")}
          aria-hidden="true"
        />
        <span className="sr-only">Account menu</span>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-border bg-card shadow-lg"
        >
          <div className="border-b border-border px-4 py-3">
            <p className="truncate text-sm font-semibold">{staffName}</p>
            <p className="truncate text-xs text-muted-foreground">{staffEmail}</p>
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="size-3 text-brand-plum" aria-hidden="true" />
              <span className="font-medium">{branchCode}</span>
              {branchName ? <span className="truncate">· {branchName}</span> : null}
            </p>
          </div>
          <div className="flex flex-col py-1 text-sm">
            {inAdmin ? (
              <Link
                href="/staff"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex min-h-10 items-center gap-2 px-4 hover:bg-muted"
              >
                <Store className="size-4 text-muted-foreground" aria-hidden="true" />
                Staff portal
              </Link>
            ) : canAdmin ? (
              <Link
                href="/admin"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex min-h-10 items-center gap-2 px-4 hover:bg-muted"
              >
                <Store className="size-4 text-muted-foreground" aria-hidden="true" />
                Admin portal
              </Link>
            ) : null}
            <Link
              href="/select-branch"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex min-h-10 items-center gap-2 px-4 hover:bg-muted"
            >
              <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
              Switch branch
            </Link>
          </div>
          <form action={logoutAction} className="border-t border-border p-1.5">
            <button
              type="submit"
              role="menuitem"
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-sm font-medium text-destructive hover:bg-destructive/10"
            >
              <LogOut className="size-4" aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
