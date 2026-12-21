"use client";

import { useState } from "react";

import {
  evaluateSlotCapacity,
  slotCapacityKey,
  slotCapacityWarning,
  type CapacityRuleMap,
} from "@/lib/domain/capacity";
import { reassignOrderScheduleAction } from "@/lib/orders/actions";

export function ScheduleForm({
  orderId,
  currentDate,
  currentSlotId,
  slots,
  capacity,
}: {
  orderId: string;
  currentDate: string;
  currentSlotId: string;
  slots: { id: string; letter: string; label: string }[];
  capacity: CapacityRuleMap;
}) {
  const [date, setDate] = useState(currentDate);
  const [slotId, setSlotId] = useState(currentSlotId);
  const snapshot = slotId ? capacity[slotCapacityKey(date, slotId)] : undefined;
  const warning = slotCapacityWarning(
    evaluateSlotCapacity(snapshot?.maxOrders ?? null, snapshot?.currentCount ?? 0),
  );

  return (
    <form
      action={reassignOrderScheduleAction}
      className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-3"
    >
      <input type="hidden" name="order_id" value={orderId} />
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Fulfillment date
        <input
          name="fulfillment_date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          required
          className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Delivery / pickup time
        <select
          name="slot_id"
          value={slotId}
          onChange={(event) => setSlotId(event.target.value)}
          required
          className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
        >
          {slots.map((slot) => (
            <option key={slot.id} value={slot.id}>
              {slot.label.toLowerCase() === "open time"
                ? slot.label
                : `${slot.letter} · ${slot.label}`}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end">
        <button
          type="submit"
          className="min-h-10 w-full rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
        >
          Save schedule
        </button>
      </div>
      {warning ? (
        <p
          role="status"
          className="rounded-xl border border-warning/40 bg-warning/15 px-3 py-2 text-sm font-medium text-warning sm:col-span-3"
        >
          {warning}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground sm:col-span-3">
        Changing the date or slot reassigns the shelf code and flags the tag outdated.
      </p>
    </form>
  );
}
