import { ClipboardCheck, Package, ScanLine, Wallet } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/domain/access";

export const instant = false;

const nextModules = [
  {
    title: "Scan & quick view",
    description: "Scan order tags or unit codes",
    icon: ScanLine,
  },
  {
    title: "Production list",
    description: "Today's orders by batch color",
    icon: Package,
  },
  {
    title: "Payments to verify",
    description: "Check payment proofs and references",
    icon: Wallet,
  },
  {
    title: "Daily checklist",
    description: "Opening, during and closing tasks",
    icon: ClipboardCheck,
  },
];

export default async function StaffHomePage() {
  const { staff, branch } = await requireWorkingBranch();

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl bg-brand-gradient p-[2px] shadow-sm">
        <div className="rounded-[calc(1rem-2px)] bg-card px-5 py-4">
          <p className="text-sm text-muted-foreground">Working branch</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">{branch.code}</p>
          <p className="text-sm text-muted-foreground">{branch.name}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 text-sm">
        <p className="font-medium">{staff.fullName}</p>
        <p className="mt-0.5 text-muted-foreground">
          {staff.roles.map((role) => ROLE_LABELS[role]).join(" · ")}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {nextModules.map((module) => {
          const Icon = module.icon;
          return (
            <Card key={module.title} className="min-h-[128px] border border-border">
              <CardHeader>
                <CardTitle className="flex flex-col gap-2 text-base">
                  <Icon className="size-6 text-brand-plum" aria-hidden="true" />
                  {module.title}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">{module.description}</p>
                <p className="mt-2 text-xs text-muted-foreground">Coming soon</p>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
