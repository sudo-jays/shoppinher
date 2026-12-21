import { Check } from "lucide-react";

import { orderPipeline, type OrderStatus } from "@/lib/domain/statusGates";
import { cn } from "@/lib/utils";

/**
 * Fluid modern stepper. Columns share the available width with minmax(0, 1fr)
 * so 4 pickup steps or 5 delivery steps always fit inside the card on any phone
 * width — no fixed minimum widths and no horizontal clipping.
 */
export function OrderPipeline({
  status,
  fulfillmentType,
  compact = false,
}: {
  status: OrderStatus;
  fulfillmentType: "pickup" | "delivery";
  compact?: boolean;
}) {
  const pipeline = orderPipeline(fulfillmentType);
  const currentIndex = pipeline.findIndex((step) => step.status === status);
  const cancelled = status === "cancelled" || status === "expired";

  if (cancelled) {
    return (
      <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive">
        This order is {status}. {fulfillmentType === "delivery" ? "Delivery" : "Pickup"} is closed.
      </p>
    );
  }

  const circleSize = compact ? "size-7" : "size-8 sm:size-9";
  const textSize = compact ? "text-[10px]" : "text-[10px] sm:text-xs";
  const lineTop = compact ? "top-[13px]" : "top-[15px] sm:top-[17px]";
  const circleText = compact ? "text-[10px]" : "text-[11px] sm:text-xs";

  return (
    <div className="w-full px-1" aria-label="Order progress">
      <ol
        className="grid w-full items-start"
        style={{ gridTemplateColumns: `repeat(${pipeline.length}, minmax(0, 1fr))` }}
      >
        {pipeline.map((step, index) => {
          const done = currentIndex > index;
          const current = currentIndex === index;
          const last = index === pipeline.length - 1;
          return (
            <li key={step.status} className="relative flex min-w-0 flex-col items-center px-0.5 text-center">
              {!last ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute left-1/2 h-0.5 w-full",
                    lineTop,
                    currentIndex > index ? "bg-success" : "bg-border",
                  )}
                />
              ) : null}
              <span
                aria-current={current ? "step" : undefined}
                className={cn(
                  "relative z-10 flex shrink-0 items-center justify-center rounded-full border-2 font-bold transition-colors",
                  circleSize,
                  circleText,
                  done
                    ? "border-success bg-success text-white"
                    : current
                      ? "border-primary bg-primary text-primary-foreground ring-4 ring-primary/20"
                      : "border-border bg-background text-muted-foreground",
                )}
              >
                {done ? (
                  <Check className={compact ? "size-3.5" : "size-4"} aria-hidden="true" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={cn(
                  "mt-1.5 max-w-full break-words font-medium leading-[1.15]",
                  textSize,
                  done
                    ? "text-success"
                    : current
                      ? "font-semibold text-brand-plum-strong"
                      : "text-muted-foreground",
                )}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
