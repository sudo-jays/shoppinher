import { Check } from "lucide-react";

import { orderPipeline, type OrderStatus } from "@/lib/domain/statusGates";
import { cn } from "@/lib/utils";

/** Modern connected stepper; stages adapt to pickup (4) vs delivery (5). */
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

  return (
    <div className="overflow-x-auto pb-2" aria-label="Order progress">
      <ol className="flex min-w-max items-start">
        {pipeline.map((step, index) => {
          const done = currentIndex > index;
          const current = currentIndex === index;
          const last = index === pipeline.length - 1;
          return (
            <li key={step.status} className="flex items-start">
              <div
                className={cn(
                  "flex flex-col items-center gap-1.5 text-center",
                  compact ? "w-[78px]" : "w-[96px] sm:w-[120px]",
                )}
              >
                <span
                  className={cn(
                    "flex items-center justify-center rounded-full border-2 font-bold transition-colors",
                    compact ? "size-7 text-[10px]" : "size-9 text-xs",
                    done
                      ? "border-success bg-success text-white"
                      : current
                        ? "border-primary bg-primary text-primary-foreground shadow-[0_0_0_4px_rgba(216,27,127,0.18)]"
                        : "border-border bg-background text-muted-foreground",
                  )}
                  aria-current={current ? "step" : undefined}
                >
                  {done ? <Check className={compact ? "size-3.5" : "size-4"} aria-hidden="true" /> : index + 1}
                </span>
                <span
                  className={cn(
                    "font-medium leading-tight",
                    compact ? "text-[10px]" : "text-[11px] sm:text-xs",
                    done
                      ? "text-success"
                      : current
                        ? "font-semibold text-brand-plum-strong"
                        : "text-muted-foreground",
                  )}
                >
                  {step.label}
                </span>
              </div>
              {!last ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-0.5 shrink-0 rounded-full",
                    compact ? "mt-3.5 w-4" : "mt-[18px] w-6 sm:w-10",
                    currentIndex > index ? "bg-success" : "bg-border",
                  )}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
