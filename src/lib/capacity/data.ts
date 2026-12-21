import "server-only";

import { query } from "@/lib/db/server";
import {
  evaluateSlotCapacity,
  slotCapacityKey,
  type CapacityRuleMap,
} from "@/lib/domain/capacity";

/** FR-ORD-09: all capacity rules for a branch (off when no row exists). */
export async function loadCapacityMap(branchId: string): Promise<CapacityRuleMap> {
  const result = await query<{
    date: string;
    slot_id: string;
    max_orders: number;
    current_count: number;
  }>(
    `select to_char(cr.date, 'YYYY-MM-DD') as date,
            cr.slot_id,
            cr.max_orders,
            (select count(*)::int
               from orders o
              where o.branch_id = cr.branch_id
                and o.fulfillment_date = cr.date
                and o.slot_id = cr.slot_id
                and o.status not in ('cancelled', 'expired')) as current_count
     from capacity_rules cr
     where cr.branch_id = $1
     order by cr.date, cr.slot_id`,
    [branchId],
  );
  const map: CapacityRuleMap = {};
  for (const row of result.rows) {
    map[slotCapacityKey(row.date, row.slot_id)] = {
      maxOrders: Number(row.max_orders),
      currentCount: Number(row.current_count),
    };
  }
  return map;
}

export interface CapacityDaySlot {
  id: string;
  letter: string;
  label: string;
  colorHex: string;
  maxOrders: number | null;
  currentCount: number;
  atOrOver: boolean;
  remaining: number | null;
  warning: string | null;
}

export interface CapacityDayData {
  date: string;
  slots: CapacityDaySlot[];
}

/** Admin capacity screen: active slots for a branch/date with rule + booked count. */
export async function loadCapacityDay(
  branchId: string,
  date: string,
): Promise<CapacityDayData> {
  const result = await query<{
    id: string;
    letter: string;
    label: string;
    color_hex: string;
    max_orders: number | null;
    current_count: number;
  }>(
    `select ts.id, ts.letter, ts.label, ts.color_hex,
            cr.max_orders,
            (select count(*)::int
               from orders o
              where o.branch_id = $1
                and o.fulfillment_date = $2::date
                and o.slot_id = ts.id
                and o.status not in ('cancelled', 'expired')) as current_count
     from time_slots ts
     left join capacity_rules cr
       on cr.branch_id = $1 and cr.date = $2::date and cr.slot_id = ts.id
     where ts.is_active
     order by ts.sort_order, ts.letter`,
    [branchId, date],
  );

  return {
    date,
    slots: result.rows.map((row) => {
      const maxOrders = row.max_orders === null ? null : Number(row.max_orders);
      const check = evaluateSlotCapacity(maxOrders, Number(row.current_count));
      return {
        id: row.id,
        letter: row.letter,
        label: row.label,
        colorHex: row.color_hex,
        maxOrders,
        currentCount: check.currentCount,
        atOrOver: check.atOrOver,
        remaining: check.remaining,
        warning: check.limited
          ? check.atOrOver
            ? `${check.currentCount}/${check.maxOrders} booked — at or over capacity`
            : `${check.currentCount}/${check.maxOrders} booked · ${check.remaining} remaining`
          : null,
      };
    }),
  };
}
