import {
  AlertTriangle,
  Banknote,
  BellRing,
  CheckCircle2,
  CircleAlert,
  CircleDollarSign,
  Clock,
  Hammer,
  RotateCcw,
  TrendingUp,
  Truck,
  XCircle,
} from "lucide-react";

import {
  orderStage,
  type OrderStatus,
  type ProductionTone,
} from "@/lib/domain/statusGates";
import { cn } from "@/lib/utils";

const TONES: Record<ProductionTone, string> = {
  warning: "border-warning/40 bg-warning/15 text-warning",
  info: "border-info/40 bg-info/15 text-info",
  success: "border-success/40 bg-success/15 text-success",
  danger: "border-destructive/40 bg-destructive/15 text-destructive",
  muted: "border-border bg-secondary text-muted-foreground",
};

/** The single visible order/stage pill (labels adapt to pickup vs delivery). */
export function OrderStatusBadge({
  status,
  fulfillmentType = "pickup",
  className,
}: {
  status: OrderStatus;
  fulfillmentType?: "pickup" | "delivery";
  className?: string;
}) {
  const stage = orderStage(status, fulfillmentType);
  const Icon =
    status === "out_for_delivery"
      ? Truck
      : status === "in_production"
        ? Hammer
        : status === "completed" || status === "ready"
          ? CheckCircle2
          : status === "cancelled" || status === "expired"
            ? XCircle
            : Clock;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
        TONES[stage.tone],
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {stage.label}
    </span>
  );
}

export type PaymentStatusValue =
  | "unpaid"
  | "partially_paid"
  | "paid"
  | "overpaid"
  | "refunded"
  | "to_collect_from_rider";

const PAYMENT_STYLES: Record<
  PaymentStatusValue,
  { label: string; className: string; icon: typeof CircleAlert }
> = {
  unpaid: {
    label: "Unpaid",
    className: "border-destructive/40 bg-destructive/15 text-destructive",
    icon: CircleAlert,
  },
  partially_paid: {
    label: "Partially paid",
    className: "border-warning/40 bg-warning/15 text-warning",
    icon: CircleDollarSign,
  },
  paid: {
    label: "Paid",
    className: "border-success/40 bg-success/15 text-success",
    icon: CheckCircle2,
  },
  overpaid: {
    label: "Overpaid",
    className: "border-info/40 bg-info/15 text-info",
    icon: TrendingUp,
  },
  refunded: {
    label: "Refunded",
    className: "border-brand-plum/40 bg-brand-plum/10 text-brand-plum-strong",
    icon: RotateCcw,
  },
  to_collect_from_rider: {
    label: "To collect from rider",
    className: "border-warning/40 bg-warning/15 text-warning",
    icon: Banknote,
  },
};

/** Distinct payment-status pill (Unpaid / Partially paid / Paid / Overpaid / Refunded / To collect from rider). */
export function PaymentStatusBadge({
  status,
  className,
  perspective = "staff",
}: {
  status: string;
  className?: string;
  /** Customers see rider-collected COD as settled instead of an internal rider receivable. */
  perspective?: "staff" | "customer";
}) {
  const baseStyle = PAYMENT_STYLES[status as PaymentStatusValue] ?? {
    label: status.replaceAll("_", " "),
    className: "border-border bg-secondary text-muted-foreground",
    icon: CircleAlert,
  };
  const style =
    perspective === "customer" && status === "to_collect_from_rider"
      ? {
          label: "Settled",
          className: "border-success/40 bg-success/15 text-success",
          icon: CheckCircle2,
        }
      : baseStyle;
  const Icon = style.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold capitalize",
        style.className,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {style.label}
    </span>
  );
}

export function BalanceRequestedBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-info/40 bg-info/15 px-2.5 py-1 text-xs font-semibold text-info",
        className,
      )}
    >
      <BellRing className="size-3.5" aria-hidden="true" />
      Balance requested
    </span>
  );
}

export function TagOutdatedBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/15 px-2.5 py-1 text-xs font-semibold text-destructive",
        className,
      )}
    >
      <AlertTriangle className="size-3.5" aria-hidden="true" />
      Tag outdated
    </span>
  );
}
