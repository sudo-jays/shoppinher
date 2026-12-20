import {
  CheckCircle2,
  CircleDashed,
  Clock,
  Hammer,
  Truck,
  XCircle,
} from "lucide-react";

import {
  ORDER_STATUS_LABELS,
  productionStatus,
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

const ICONS = {
  warning: Clock,
  info: Hammer,
  success: CheckCircle2,
  danger: XCircle,
  muted: CircleDashed,
} as const;

/** Prominent, readable production-stage pill (Not started / In production / Ready…). */
export function ProductionStatusBadge({
  status,
  className,
}: {
  status: OrderStatus;
  className?: string;
}) {
  const info = productionStatus(status);
  const Icon = status === "out_for_delivery" ? Truck : ICONS[info.tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
        TONES[info.tone],
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {info.label}
    </span>
  );
}

/** Full order status pill with distinct color and icon. */
export function OrderStatusBadge({
  status,
  className,
}: {
  status: OrderStatus;
  className?: string;
}) {
  const tone: ProductionTone =
    status === "confirmed"
      ? "info"
      : status === "in_production"
        ? "warning"
        : status === "ready" || status === "completed"
          ? "success"
          : status === "cancelled" || status === "expired"
            ? "danger"
            : status === "out_for_delivery"
              ? "info"
              : "muted";
  const Icon =
    status === "out_for_delivery"
      ? Truck
      : status === "completed" || status === "ready"
        ? CheckCircle2
        : status === "cancelled" || status === "expired"
          ? XCircle
          : status === "in_production"
            ? Hammer
            : Clock;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
        TONES[tone],
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {ORDER_STATUS_LABELS[status] ?? status}
    </span>
  );
}
