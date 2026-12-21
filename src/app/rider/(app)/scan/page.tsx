import { RiderScanClient } from "./rider-scan-client";

export const instant = false;

export default function RiderScanPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Scan</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Pick up an assigned order or check a delivery stub.
        </p>
      </div>
      <RiderScanClient />
    </div>
  );
}
