"use client";

import { useState } from "react";

import { setDeliveryCarrierAction } from "@/lib/orders/actions";
import { formatPeso } from "@/lib/domain/costing";

interface RiderOption {
  id: string;
  fullName: string;
  plateNo: string | null;
  defaultFee: number;
}

const FIELD =
  "min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground sm:min-h-10";
const LABEL = "text-[11px] font-medium text-muted-foreground";

export function DispatchAssignForm({
  orderId,
  returnTo,
  carrierType,
  riderId,
  courierName,
  courierRef,
  riderFee,
  riders,
}: {
  orderId: string;
  returnTo: string;
  carrierType: string | null;
  riderId: string | null;
  courierName: string | null;
  courierRef: string | null;
  riderFee: number;
  riders: RiderOption[];
}) {
  const [type, setType] = useState<"rider" | "courier">(
    carrierType === "courier" ? "courier" : "rider",
  );
  const [selectedRider, setSelectedRider] = useState(riderId ?? "");
  const [courier, setCourier] = useState(courierName ?? "");
  const [bookingRef, setBookingRef] = useState(courierRef ?? "");
  const [fee, setFee] = useState(riderFee > 0 ? String(riderFee) : "");

  function changeRider(nextRiderId: string) {
    setSelectedRider(nextRiderId);
    const rider = riders.find((item) => item.id === nextRiderId);
    if (rider && rider.defaultFee > 0 && (fee === "" || Number(fee) === 0)) {
      setFee(String(rider.defaultFee));
    }
  }

  return (
    <form
      action={setDeliveryCarrierAction}
      className="mt-3 grid min-w-0 gap-2 rounded-xl border border-border/80 bg-muted/30 p-3 sm:grid-cols-2"
    >
      <input type="hidden" name="order_id" value={orderId} />
      <input type="hidden" name="return_to" value={returnTo} />
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Carrier</span>
        <select
          name="carrier_type"
          value={type}
          onChange={(event) => setType(event.target.value as "rider" | "courier")}
          className={FIELD}
        >
          <option value="rider">In-house rider</option>
          <option value="courier">Third-party courier</option>
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Fee to rider / courier ₱</span>
        <input
          name="rider_fee"
          type="number"
          min={0}
          step="0.01"
          value={fee}
          onChange={(event) => setFee(event.target.value)}
          placeholder="0.00"
          className={FIELD}
        />
      </label>

      {type === "rider" ? (
        <>
          <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <span className={LABEL}>Rider *</span>
            <select
              name="rider_id"
              value={selectedRider}
              onChange={(event) => changeRider(event.target.value)}
              required
              className={FIELD}
            >
              <option value="">Choose rider…</option>
              {riders.map((rider) => (
                <option key={rider.id} value={rider.id}>
                  {rider.fullName}
                  {rider.plateNo ? ` · ${rider.plateNo}` : ""}
                  {rider.defaultFee > 0 ? ` · ${formatPeso(rider.defaultFee)}` : ""}
                </option>
              ))}
            </select>
          </label>
          <input type="hidden" name="courier_name" value="" />
          <input type="hidden" name="courier_ref" value="" />
        </>
      ) : (
        <>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={LABEL}>Courier name *</span>
            <input
              name="courier_name"
              value={courier}
              onChange={(event) => setCourier(event.target.value)}
              required
              placeholder="e.g. Lalamove"
              className={FIELD}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={LABEL}>Booking ref</span>
            <input
              name="courier_ref"
              value={bookingRef}
              onChange={(event) => setBookingRef(event.target.value)}
              className={FIELD}
            />
          </label>
          <input type="hidden" name="rider_id" value="" />
        </>
      )}

      <div className="sm:col-span-2">
        <button
          type="submit"
          className="min-h-11 w-full rounded-lg border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary sm:min-h-10 sm:w-auto"
        >
          {carrierType ? "Update carrier" : "Assign carrier"}
        </button>
      </div>
    </form>
  );
}
