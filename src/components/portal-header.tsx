import Image from "next/image";
import { MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions";

/** Shared top bar for the staff portal and the back office (mobile + desktop). */
export function PortalHeader({
  staffName,
  branchCode,
  branchName,
  subtitle,
}: {
  staffName: string;
  branchCode: string;
  branchName?: string;
  subtitle?: string;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Image
            src="/brand/shoppinher-logo.jpg"
            alt=""
            width={36}
            height={36}
            unoptimized
            className="size-8 rounded-full object-cover ring-2 ring-brand/15"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight">
              Shoppinher
              {subtitle ? <span className="text-muted-foreground"> · {subtitle}</span> : null}
            </p>
            <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
              <MapPin className="size-3 text-brand-plum" aria-hidden="true" />
              <span className="font-medium">{branchCode}</span>
              {branchName ? <span className="hidden sm:inline">· {branchName}</span> : null}
              <span className="text-muted-foreground/60">·</span>
              <span className="truncate">{staffName}</span>
            </p>
          </div>
        </div>
        <form action={logoutAction}>
          <Button type="submit" variant="outline" className="h-10 px-3 text-sm">
            Sign out
          </Button>
        </form>
      </div>
    </header>
  );
}
