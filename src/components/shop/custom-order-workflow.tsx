import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export const CUSTOM_ORDER_WORKFLOW_STEPS = [
  {
    title: "Choose & request",
    description: "Pick size, options, notes and reference photos. No payment yet.",
  },
  {
    title: "Staff review & quote",
    description: "Our team checks materials and sends a versioned quote.",
  },
  {
    title: "Accept or request changes",
    description: "Review the quote and accept, ask for changes, or decline.",
  },
  {
    title: "Pay downpayment",
    description: "Pay at least the minimum downpayment to confirm the order.",
  },
  {
    title: "Production & handover",
    description: "We prepare your arrangement, then pickup or delivery.",
  },
] as const;

/**
 * Visual workflow for custom quoted orders. Pass `currentStep` (1–5) on
 * customer-facing tracker/status surfaces; omit it for the explanatory prompt.
 */
export function CustomOrderWorkflow({
  currentStep,
  className,
}: {
  currentStep?: number;
  className?: string;
}) {
  return (
    <ol
      aria-label="Custom order workflow"
      className={cn("grid gap-2 sm:grid-cols-5", className)}
    >
      {CUSTOM_ORDER_WORKFLOW_STEPS.map((step, index) => {
        const number = index + 1;
        const done = currentStep !== undefined && currentStep > number;
        const current = currentStep !== undefined && currentStep === number;
        return (
          <li
            key={step.title}
            aria-current={current ? "step" : undefined}
            className={cn(
              "min-w-0 rounded-xl border p-2.5 text-left sm:p-2",
              done
                ? "border-success/40 bg-success/5"
                : current
                  ? "border-primary bg-primary/5 ring-2 ring-primary/15"
                  : "border-border bg-background",
            )}
          >
            <span
              className={cn(
                "inline-flex size-6 items-center justify-center rounded-full text-[11px] font-bold",
                done
                  ? "bg-success text-white"
                  : current
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden="true" /> : number}
            </span>
            <p className="mt-1.5 text-xs font-semibold leading-tight">{step.title}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
              {step.description}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
