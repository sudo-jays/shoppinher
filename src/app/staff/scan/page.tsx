import { ScanForm } from "./scan-form";

export const instant = false;

export default async function StaffScanPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const defaultNext =
    typeof params.next === "string" && params.next.startsWith("/staff")
      ? params.next
      : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Scan</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Scan a generic SKU label, variant SKU, unit or order QR.
        </p>
      </div>
      <div className="rounded-2xl border border-border bg-card p-4">
        <ScanForm defaultNext={defaultNext} />
      </div>
    </div>
  );
}
