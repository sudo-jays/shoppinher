/** Pure order status/gate rules mirrored from SQL `set_order_status` (DESIGN §10). */

import type { StaffRole } from "./access";

export type OrderStatus =
  | "quote_pending"
  | "quoted"
  | "awaiting_payment"
  | "confirmed"
  | "in_production"
  | "ready"
  | "out_for_delivery"
  | "completed"
  | "cancelled"
  | "expired";

/** Orders still in the operational pipeline (not completed, cancelled or expired). */
export const ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = [
  "quote_pending",
  "quoted",
  "awaiting_payment",
  "confirmed",
  "in_production",
  "ready",
  "out_for_delivery",
];

/** Dashboard display order, from newest quote to fulfillment. */
export const DASHBOARD_ORDER_STATUSES: readonly OrderStatus[] = [
  "confirmed",
  "in_production",
  "ready",
  "out_for_delivery",
  "awaiting_payment",
  "quoted",
  "quote_pending",
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  quote_pending: "Quote pending",
  quoted: "Quoted",
  awaiting_payment: "Awaiting payment",
  confirmed: "Confirmed",
  in_production: "In production",
  ready: "Ready",
  out_for_delivery: "Out for delivery",
  completed: "Completed",
  cancelled: "Cancelled",
  expired: "Expired",
};

export const STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  // Quote statuses only change through the dedicated quote functions/actions
  // (send_quote / respond_quote / expire_quotes); staff can only cancel.
  quote_pending: ["cancelled"],
  quoted: ["cancelled"],
  awaiting_payment: ["confirmed", "expired", "cancelled"],
  confirmed: ["in_production", "ready", "completed", "cancelled"],
  in_production: ["ready", "cancelled"],
  ready: ["in_production", "out_for_delivery", "completed", "cancelled"],
  out_for_delivery: ["completed", "ready"],
  completed: [],
  cancelled: [],
  expired: ["awaiting_payment", "cancelled"],
};

export interface StatusActionContext {
  status: OrderStatus;
  roles: readonly StaffRole[];
  fulfillmentType: "pickup" | "delivery";
  deliveryFeeStatus: "not_applicable" | "pending" | "set";
  balance: number;
  minPaymentRequired: number;
  amountPaid: number;
  hasCarrier: boolean;
  hasVerifiedPayments: boolean;
}

export interface StatusAction {
  to: OrderStatus;
  label: string;
  variant: "default" | "outline" | "destructive";
  /** Whether an Owner/Cashier gate override with reason is allowed for this action. */
  canOverride: boolean;
  blockedBy?: string;
}

function roleAllowed(to: OrderStatus, roles: readonly StaffRole[]): boolean {
  const owner = roles.includes("owner");
  const cashier = roles.includes("cashier");
  const florist = roles.includes("florist");
  if (to === "in_production" || to === "ready") return owner || cashier || florist;
  if (["confirmed", "out_for_delivery", "completed", "cancelled"].includes(to)) {
    return owner || cashier;
  }
  return false;
}

/** Gate failure message for a transition, or null when the transition is allowed. */
export function gateBlockReason(context: StatusActionContext, to: OrderStatus): string | null {
  if (to === "confirmed" && context.minPaymentRequired > 0) {
    const paid = context.amountPaid;
    if (paid < context.minPaymentRequired) {
      return `Minimum downpayment of ₱${context.minPaymentRequired.toFixed(2)} must be verified before confirming this order`;
    }
  }
  if (to === "out_for_delivery") {
    if (context.deliveryFeeStatus !== "set") return "Delivery fee must be set before dispatch";
    if (!context.hasCarrier) return "Assign a rider or courier before dispatch";
  }
  if (to === "completed" && context.status === "ready" && context.balance !== 0) {
    return "Balance must be settled before completing a pickup";
  }
  return null;
}

/**
 * Actions the current staff member can attempt from the current status.
 * Fulfillment-specific transitions are filtered by pickup vs delivery so a
 * pickup order never offers dispatch and a delivery order never offers
 * pickup completion before dispatch.
 */
export function availableStatusActions(context: StatusActionContext): StatusAction[] {
  let next = STATUS_TRANSITIONS[context.status] ?? [];
  if (context.status === "confirmed") {
    next = next.filter((to) => to !== "completed");
  }
  if (context.status === "ready") {
    next = next.filter((to) => {
      if (to === "out_for_delivery") return context.fulfillmentType === "delivery";
      if (to === "completed") return context.fulfillmentType === "pickup";
      return true;
    });
  }
  const actions: StatusAction[] = [];
  for (const to of next) {
    if (!roleAllowed(to, context.roles)) continue;
    const blocked = gateBlockReason(context, to);
    const ownerOrCashier = context.roles.includes("owner") || context.roles.includes("cashier");
    if (to === "cancelled" && context.hasVerifiedPayments && !context.roles.includes("owner")) {
      continue;
    }
    const label: Record<OrderStatus, string> = {
      quote_pending: "Request changes",
      quoted: "Send quote",
      awaiting_payment: "Awaiting payment",
      confirmed: "Confirm",
      in_production: context.status === "ready" ? "Undo Ready" : "Start production",
      ready: context.status === "out_for_delivery" ? "Return to Ready" : "Mark Ready",
      out_for_delivery: "Out for delivery",
      completed: context.status === "ready" ? "Complete pickup" : "Mark delivered",
      cancelled: "Cancel order",
      expired: "Expired",
    };
    const isPickupBalanceGuard = to === "completed" && context.status === "ready";
    // Minimum downpayment is a hard guard (no override): the customer must
    // have verified payments at least equal to the minimum before confirmation.
    const isPaymentMinimumGuard = to === "confirmed" && Boolean(blocked);
    actions.push({
      to,
      label: label[to],
      variant: to === "cancelled" ? "destructive" : to === "completed" ? "default" : "outline",
      canOverride:
        Boolean(blocked) &&
        ownerOrCashier &&
        to !== "cancelled" &&
        !isPickupBalanceGuard &&
        !isPaymentMinimumGuard,
      ...(blocked ? { blockedBy: blocked } : {}),
    });
  }
  return actions;
}

/** High-impact transitions that must be confirmed in a dialog before submit. */
export function statusActionRequiresConfirm(
  fromStatus: OrderStatus,
  action: Pick<StatusAction, "to" | "blockedBy">,
): boolean {
  if (action.blockedBy) return true;
  if (action.to === "in_production" && fromStatus === "ready") return true;
  return ["ready", "out_for_delivery", "completed", "cancelled"].includes(action.to);
}

export type ProductionTone = "warning" | "info" | "success" | "danger" | "muted";

/**
 * Single source of truth for the one visible order/stage pill. Labels adapt to
 * fulfillment type (pickup vs delivery) so there is no duplicate status pill.
 */
export function orderStage(
  status: OrderStatus,
  fulfillmentType: "pickup" | "delivery" = "pickup",
): { label: string; tone: ProductionTone } {
  switch (status) {
    case "confirmed":
      return { label: "Not started", tone: "warning" };
    case "in_production":
      return { label: "In production", tone: "info" };
    case "ready":
      return {
        label: fulfillmentType === "delivery" ? "Ready for delivery" : "Ready for pickup",
        tone: "success",
      };
    case "out_for_delivery":
      return { label: "Out for delivery", tone: "info" };
    case "completed":
      return {
        label: fulfillmentType === "delivery" ? "Delivered" : "Completed",
        tone: "success",
      };
    case "cancelled":
      return { label: "Cancelled", tone: "danger" };
    case "expired":
      return { label: "Expired", tone: "danger" };
    case "awaiting_payment":
      return { label: "Awaiting payment", tone: "warning" };
    case "quoted":
      return { label: "Quoted", tone: "muted" };
    case "quote_pending":
      return { label: "Quote pending", tone: "muted" };
    default:
      return { label: ORDER_STATUS_LABELS[status] ?? status, tone: "muted" };
  }
}

/** Dynamic pipeline steps: pickup has 4 stages, delivery has 5. */
export function orderPipeline(
  fulfillmentType: "pickup" | "delivery",
): { status: OrderStatus; label: string }[] {
  if (fulfillmentType === "delivery") {
    return [
      { status: "confirmed", label: "Confirmed" },
      { status: "in_production", label: "In production" },
      { status: "ready", label: "Ready" },
      { status: "out_for_delivery", label: "Out for delivery" },
      { status: "completed", label: "Delivered" },
    ];
  }
  return [
    { status: "confirmed", label: "Confirmed" },
    { status: "in_production", label: "In production" },
    { status: "ready", label: "Ready for pickup" },
    { status: "completed", label: "Completed" },
  ];
}

/** Fulfillment type/address can change only before dispatch or completion. */
export function canChangeFulfillmentType(status: OrderStatus): boolean {
  return status === "confirmed" || status === "in_production" || status === "ready";
}

export function statusClasses(status: string): string {
  switch (status) {
    case "completed":
      return "bg-success/10 text-success border-success/30";
    case "ready":
      return "bg-info/10 text-info border-info/30";
    case "in_production":
    case "confirmed":
      return "bg-warning/10 text-warning border-warning/30";
    case "cancelled":
    case "expired":
      return "bg-destructive/10 text-destructive border-destructive/30";
    default:
      return "bg-secondary text-secondary-foreground border-border";
  }
}
