import { redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { loadCapacityDay } from "@/lib/capacity/data";
import { setSlotCapacityAction } from "@/lib/capacity/actions";
import { getManilaToday } from "@/lib/db/manila";
import { canViewAudit } from "@/lib/domain/access";
import { formatManilaDate, isValidIsoDate } from "@/lib/domain/format";

export const instant = false;

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";

export default async function AdminCapacityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!canViewAudit(staff.roles)) redirect("/admin");
  const params = await searchParams;
  const activeBranches = staff.branches.filter((item) => item.isActive);
  const branchParam = firstParam(params.branch);
  const selectedBranch = activeBranches.find((item) => item.id === branchParam) ?? branch;
  const today = await getManilaToday();
  const dateParam = firstParam(params.date);
  const selectedDate = isValidIsoDate(dateParam) ? dateParam : today;
  const data = await loadCapacityDay(selectedBranch.id, selectedDate);
  const limitedCount = data.slots.filter((slot) => slot.maxOrders !== null).length;
  const atOrOverCount = data.slots.filter((slot) => slot.atOrOver).length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/admin" label="Admin" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Slot capacity
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Optional max orders per branch, date and time slot. Leave blank for no limit; staff see
          an over-capacity warning but can still proceed.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="size-4 text-brand-plum" aria-hidden="true" />
            Branch &amp; date
          </CardTitle>
          <CardDescription>
            {selectedBranch.code} · {selectedBranch.name} · {formatManilaDate(selectedDate)} —{" "}
            {limitedCount} limited slot{limitedCount === 1 ? "" : "s"}
            {atOrOverCount > 0 ? `, ${atOrOverCount} at/over capacity` : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            method="get"
            action="/admin/capacity"
            className="grid min-w-0 gap-3 sm:grid-cols-3 lg:items-end"
          >
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Branch
              <select name="branch" defaultValue={selectedBranch.id} className={FIELD}>
                {activeBranches.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code} · {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Date
              <input name="date" type="date" defaultValue={selectedDate} className={FIELD} />
            </label>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
            >
              Show slots
            </button>
          </form>
        </CardContent>
      </Card>

      <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.slots.map((slot) => (
          <Card key={slot.id} className="min-w-0">
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slot.colorHex }}
                  />
                  <span className="break-words">
                    {slot.letter} · {slot.label}
                  </span>
                </span>
                <Badge
                  variant={
                    slot.maxOrders === null
                      ? "outline"
                      : slot.atOrOver
                        ? "destructive"
                        : "secondary"
                  }
                >
                  {slot.maxOrders === null
                    ? "No limit"
                    : slot.atOrOver
                      ? "At/over capacity"
                      : "Limited"}
                </Badge>
              </CardTitle>
              <CardDescription>
                {slot.currentCount} active order{slot.currentCount === 1 ? "" : "s"} booked
                {slot.warning ? ` · ${slot.warning}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={setSlotCapacityAction} className="flex min-w-0 flex-col gap-2">
                <input type="hidden" name="branch_id" value={selectedBranch.id} />
                <input type="hidden" name="date" value={selectedDate} />
                <input type="hidden" name="slot_id" value={slot.id} />
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Max orders (blank = no limit)
                  <input
                    name="max_orders"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    defaultValue={slot.maxOrders ?? ""}
                    placeholder="No limit"
                    className={FIELD}
                  />
                </label>
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary"
                >
                  Save slot capacity
                </button>
              </form>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
