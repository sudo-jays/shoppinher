import Image from "next/image";

import { BackButton } from "@/components/back-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";
import { pinLockRemainingMinutes } from "@/lib/domain/rider";
import { serverEnv } from "@/lib/env";
import {
  createRiderAction,
  resetRiderPinAction,
  updateRiderAction,
} from "@/lib/riders/actions";

export const instant = false;

interface RiderRow {
  id: string;
  full_name: string;
  mobile: string | null;
  plate_no: string | null;
  photo_path: string | null;
  default_fee: string;
  is_active: boolean;
  pin_set: boolean;
  pin_set_at: Date | string | null;
  pin_locked_until: Date | string | null;
}

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground sm:min-h-10 sm:text-sm";
const LABEL = "text-xs font-medium text-muted-foreground";

function RiderFields({ rider }: { rider?: RiderRow }) {
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
        <span className={LABEL}>Full name *</span>
        <input
          name="full_name"
          defaultValue={rider?.full_name ?? ""}
          required
          className={FIELD}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Mobile</span>
        <input
          name="mobile"
          defaultValue={rider?.mobile ?? ""}
          inputMode="tel"
          placeholder="0917 123 4567"
          className={FIELD}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Motorcycle plate no.</span>
        <input
          name="plate_no"
          defaultValue={rider?.plate_no ?? ""}
          placeholder="ABC-1234"
          autoCapitalize="characters"
          className={FIELD}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Default rider fee ₱</span>
        <input
          name="default_fee"
          type="number"
          min={0}
          step="0.01"
          defaultValue={rider ? Number(rider.default_fee) : 0}
          className={FIELD}
        />
      </label>
      <div className="flex min-w-0 flex-col gap-1">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="is_active"
            defaultChecked={rider ? rider.is_active : true}
            className="size-4 accent-primary"
          />
          <span className="text-sm">Active (selectable for dispatch)</span>
        </label>
        {rider?.photo_path ? (
          <label className="flex items-center gap-2">
            <input type="checkbox" name="remove_photo" className="size-4 accent-primary" />
            <span className="text-sm">Remove current photo</span>
          </label>
        ) : null}
      </div>
      <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
        <span className={LABEL}>Photo (optional, JPG/PNG/WebP ≤ 5 MB)</span>
        <input
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-medium"
        />
      </label>
    </div>
  );
}

export default async function RidersAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const { rows: riders } = await query<RiderRow>(
    `select id, full_name, mobile, plate_no, photo_path, default_fee, is_active,
            (pin_hash is not null) as pin_set, pin_set_at, pin_locked_until
     from riders
     order by is_active desc, full_name`,
  );
  const activeCount = riders.filter((rider) => rider.is_active).length;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <BackButton href="/admin" label="Admin portal" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">Riders</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Rider registry used by the dispatch board, rider payouts and the rider portal at{" "}
          <a
            href={serverEnv.riderUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-plum underline-offset-4 hover:underline"
          >
            {serverEnv.riderUrl.replace(/^https?:\/\//, "")}
          </a>
          . Riders sign in with name + PIN (no staff account); first-time PIN setup needs the
          last 4 digits of the mobile on their record, and you can reset a rider&apos;s PIN here.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add a rider</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createRiderAction} className="flex min-w-0 flex-col gap-3">
            <RiderFields />
            <div>
              <button
                type="submit"
                className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                Add rider
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          Registry ({riders.length} · {activeCount} active)
        </h2>
      </div>

      {riders.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          No riders yet. Add the shop&apos;s riders above so staff can assign deliveries.
        </div>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
          {riders.map((rider) => (
            <Card key={rider.id} className="min-w-0">
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div className="flex min-w-0 items-center gap-3">
                  {rider.photo_path ? (
                    <Image
                      src={`/api/files/${rider.photo_path}`}
                      alt={`${rider.full_name} photo`}
                      width={56}
                      height={56}
                      unoptimized
                      className="size-14 shrink-0 rounded-xl border border-border object-cover"
                    />
                  ) : (
                    <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-secondary font-mono text-sm font-semibold text-brand-plum">
                      {rider.full_name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{rider.full_name}</CardTitle>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {rider.mobile ?? "No mobile"}
                      {rider.plate_no ? ` · ${rider.plate_no}` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge variant={rider.is_active ? "secondary" : "outline"}>
                        {rider.is_active ? "Active" : "Inactive"}
                      </Badge>
                      <Badge variant="outline">
                        Default fee {formatPeso(Number(rider.default_fee))}
                      </Badge>
                      <Badge variant={rider.pin_set ? "secondary" : "outline"}>
                        {rider.pin_set ? "PIN set" : "No PIN yet"}
                      </Badge>
                      {pinLockRemainingMinutes(rider.pin_locked_until) > 0 ? (
                        <Badge variant="destructive">
                          PIN locked {pinLockRemainingMinutes(rider.pin_locked_until)}m
                        </Badge>
                      ) : null}
                    </div>
                    {rider.pin_set_at ? (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        PIN created {formatManilaDateTime(rider.pin_set_at)}
                      </p>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {rider.pin_set || pinLockRemainingMinutes(rider.pin_locked_until) > 0 ? (
                  <form action={resetRiderPinAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="rider_id" value={rider.id} />
                    <button
                      type="submit"
                      className="inline-flex min-h-10 items-center rounded-lg border border-warning/50 bg-warning/5 px-3 text-xs font-semibold text-warning hover:bg-warning/10"
                    >
                      Reset rider PIN
                    </button>
                    <span className="text-[11px] text-muted-foreground">
                      Clears PIN + signs out their devices; rider creates a new PIN with mobile
                      last 4 digits.
                    </span>
                  </form>
                ) : null}
                <details className="group">
                  <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">
                    Edit rider
                  </summary>
                  <form action={updateRiderAction} className="mt-3 flex min-w-0 flex-col gap-3">
                    <input type="hidden" name="rider_id" value={rider.id} />
                    <RiderFields rider={rider} />
                    <div>
                      <button
                        type="submit"
                        className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                      >
                        Save rider
                      </button>
                    </div>
                  </form>
                </details>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
