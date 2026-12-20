import { ScanForm } from "./scan-form";

export const instant = false;

export default function StaffScanPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Scan</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Scan a generic SKU label, variant SKU or order QR.
        </p>
      </div>
      <div className="rounded-2xl border border-border bg-card p-4">
        <ScanForm />
      </div>
    </div>
  );
}
