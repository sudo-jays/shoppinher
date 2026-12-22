import Image from "next/image";
import { LogOut } from "lucide-react";

import { RiderBottomNav } from "@/components/rider/rider-bottom-nav";
import { riderLogoutAction } from "@/lib/rider/actions";
import { requireRider } from "@/lib/rider/session";

export const instant = false;

export default async function RiderAppLayout({ children }: { children: React.ReactNode }) {
  const rider = await requireRider();
  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex w-full max-w-lg items-center gap-3 px-4 py-3">
          <Image
            src="/brand/shoppinher-logo.jpg"
            alt=""
            width={36}
            height={36}
            unoptimized
            className="size-9 shrink-0 rounded-full object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold leading-tight">{rider.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {rider.plateNo ? `${rider.plateNo} · ` : ""}Rider portal
            </p>
          </div>
          <form action={riderLogoutAction}>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <LogOut className="size-4" aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 py-4 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
        {children}
      </main>
      <RiderBottomNav />
    </div>
  );
}
