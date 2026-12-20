import Image from "next/image";
import Link from "next/link";
import { MapPin } from "lucide-react";

import { UserMenu } from "@/components/user-menu";

/** Shared top bar for the staff portal and Admin portal (mobile + desktop). */
export function PortalHeader({
  staffName,
  staffEmail,
  branchCode,
  branchName,
  subtitle,
  canAdmin,
  inAdmin = false,
}: {
  staffName: string;
  staffEmail: string;
  branchCode: string;
  branchName?: string;
  subtitle?: string;
  canAdmin: boolean;
  inAdmin?: boolean;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <Link href={inAdmin ? "/admin" : "/staff"} className="flex min-w-0 items-center gap-2">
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
            </p>
          </div>
        </Link>

        <UserMenu
          staffName={staffName}
          staffEmail={staffEmail}
          branchCode={branchCode}
          branchName={branchName}
          canAdmin={canAdmin}
          inAdmin={inAdmin}
        />
      </div>
    </header>
  );
}
