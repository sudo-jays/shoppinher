import type { StatusAction } from "@/lib/domain/statusGates";
import { setOrderStatusAction } from "@/lib/orders/actions";

/**
 * Render allowed status transitions as big forms. Gate overrides and
 * cancellations show a required reason field.
 */
export function OrderStatusForms({
  orderId,
  returnTo,
  actions,
}: {
  orderId: string;
  returnTo: string;
  actions: StatusAction[];
}) {
  if (actions.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No status changes are available for your role at this stage.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      {actions.map((action) => {
        const needsReason = action.to === "cancelled" || Boolean(action.blockedBy);
        const override = Boolean(action.blockedBy) && action.canOverride;
        return (
          <form key={action.to} action={setOrderStatusAction} className="flex flex-col gap-2">
            <input type="hidden" name="order_id" value={orderId} />
            <input type="hidden" name="return_to" value={returnTo} />
            <input type="hidden" name="to" value={action.to} />
            {override ? <input type="hidden" name="override" value="true" /> : null}
            {action.blockedBy ? (
              <p className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning">
                {action.blockedBy}
                {override ? " — enter a reason to override this gate." : ""}
              </p>
            ) : null}
            {needsReason ? (
              <input
                name="reason"
                required
                placeholder={override ? "Override reason (required)" : "Cancellation reason (required)"}
                className="min-h-11 rounded-xl border border-input bg-background px-3 text-base"
              />
            ) : null}
            <button
              type="submit"
              className={
                action.variant === "destructive"
                  ? "min-h-12 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-base font-medium text-destructive"
                  : action.variant === "default"
                    ? "min-h-12 rounded-xl bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
                    : "min-h-12 rounded-xl border border-border bg-background px-4 text-base font-medium hover:bg-muted"
              }
            >
              {override ? `Override & ${action.label}` : action.label}
            </button>
          </form>
        );
      })}
    </div>
  );
}
