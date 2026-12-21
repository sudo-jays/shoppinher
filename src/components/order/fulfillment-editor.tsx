"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  changeOrderFulfillmentAction,
  type FulfillmentChangeState,
} from "@/lib/orders/actions";

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground";
const LABEL = "text-xs font-medium text-muted-foreground";

export function FulfillmentEditor({
  orderId,
  currentType,
  recipientName,
  recipientMobile,
  addressLine,
  barangay,
  municipality,
  landmark,
  lat,
  lng,
}: {
  orderId: string;
  currentType: "pickup" | "delivery";
  recipientName: string | null;
  recipientMobile: string | null;
  addressLine: string | null;
  barangay: string | null;
  municipality: string | null;
  landmark: string | null;
  lat: string | null;
  lng: string | null;
}) {
  const [type, setType] = useState<"pickup" | "delivery">(currentType);
  const [recipient, setRecipient] = useState(recipientName ?? "");
  const [mobile, setMobile] = useState(recipientMobile ?? "");
  const [address, setAddress] = useState(addressLine ?? "");
  const [brgy, setBrgy] = useState(barangay ?? "");
  const [city, setCity] = useState(municipality ?? "");
  const [landmarkValue, setLandmarkValue] = useState(landmark ?? "");
  const [latValue, setLatValue] = useState(lat ? String(Number(lat)) : "");
  const [lngValue, setLngValue] = useState(lng ? String(Number(lng)) : "");
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [state, formAction, isPending] = useActionState<FulfillmentChangeState | null, FormData>(
    changeOrderFulfillmentAction,
    null,
  );
  const isDelivery = type === "delivery";

  function useMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("Location is not available in this browser.");
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatValue(position.coords.latitude.toFixed(6));
        setLngValue(position.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setLocationError("Could not get your location — allow location access or enter it manually.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className="border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Change fulfillment type</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Switch between pickup and delivery before dispatch/completion. Changing type resets the
        delivery fee appropriately, marks the tag outdated, and records an audit event. Delivery
        orders keep the same shelf code; pickup removes delivery details.
      </p>
      <form action={formAction} className="mt-3 flex min-w-0 flex-col gap-3">
        <input type="hidden" name="order_id" value={orderId} />
        {state?.error ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {state.error}
          </p>
        ) : null}

        <label className="flex min-w-0 flex-col gap-1 sm:max-w-xs">
          <span className={LABEL}>Fulfillment type</span>
          <select
            name="fulfillment_type"
            value={type}
            onChange={(event) => setType(event.target.value as "pickup" | "delivery")}
            className={FIELD}
          >
            <option value="pickup">Pickup</option>
            <option value="delivery">Delivery</option>
          </select>
        </label>

        {isDelivery ? (
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className={LABEL}>Recipient name *</span>
              <input
                name="recipient_name"
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
                required
                className={FIELD}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={LABEL}>Recipient mobile *</span>
              <input
                name="recipient_mobile"
                value={mobile}
                onChange={(event) => setMobile(event.target.value)}
                inputMode="tel"
                placeholder="0917 123 4567"
                required
                className={FIELD}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
              <span className={LABEL}>Street address *</span>
              <input
                name="address_line"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                required
                className={FIELD}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={LABEL}>Barangay *</span>
              <input
                name="barangay"
                value={brgy}
                onChange={(event) => setBrgy(event.target.value)}
                required
                className={FIELD}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={LABEL}>Municipality / city *</span>
              <input
                name="municipality"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                required
                className={FIELD}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
              <span className={LABEL}>Landmark (optional)</span>
              <input
                name="landmark"
                value={landmarkValue}
                onChange={(event) => setLandmarkValue(event.target.value)}
                className={FIELD}
              />
            </label>
            <div className="min-w-0 rounded-xl border border-border/70 bg-muted/20 p-3 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={LABEL}>Map pin (optional — prints a Google Maps QR)</span>
                <button
                  type="button"
                  onClick={useMyLocation}
                  disabled={locating}
                  className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                >
                  {locating ? "Locating…" : "Use my location"}
                </button>
              </div>
              <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1">
                  <span className={LABEL}>Latitude</span>
                  <input
                    name="lat"
                    value={latValue}
                    onChange={(event) => setLatValue(event.target.value)}
                    inputMode="decimal"
                    placeholder="11.585300"
                    className={FIELD}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1">
                  <span className={LABEL}>Longitude</span>
                  <input
                    name="lng"
                    value={lngValue}
                    onChange={(event) => setLngValue(event.target.value)}
                    inputMode="decimal"
                    placeholder="122.751100"
                    className={FIELD}
                  />
                </label>
              </div>
              {latValue || lngValue ? (
                <button
                  type="button"
                  onClick={() => {
                    setLatValue("");
                    setLngValue("");
                  }}
                  className="mt-2 text-xs font-medium text-muted-foreground underline underline-offset-4"
                >
                  Clear map pin
                </button>
              ) : null}
              {locationError ? (
                <p role="alert" className="mt-2 text-xs text-warning">
                  {locationError}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <div>
          <Button type="submit" variant="outline" className="min-h-11" disabled={isPending}>
            {isPending ? "Saving…" : "Save fulfillment type"}
          </Button>
        </div>
      </form>
    </div>
  );
}
