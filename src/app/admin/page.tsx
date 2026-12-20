import type { Metadata } from "next";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Back office" };

const UPCOMING = [
  { title: "Orders", phase: "Phase 1A", description: "Website, Facebook and walk-in orders in one list." },
  { title: "POS", phase: "Phase 1A", description: "Counter sales with QR scanning." },
  { title: "Products", phase: "Phase 1A", description: "Designs, sizes, SKUs, recipes and QR labels." },
  { title: "Materials", phase: "Phase 1A", description: "Stock ledger, opening stock, wastage." },
  { title: "Payments", phase: "Phase 1A", description: "GCash, Maribank and BDO verification queue." },
  { title: "Deliveries & Riders", phase: "Phase 1B", description: "Dispatch, delivery forms, rider payouts." },
  { title: "Cash", phase: "Phase 1B", description: "Cash drawer, expenses, cash advances." },
  { title: "Reports", phase: "Phase 1B", description: "Daily sales and cash reports." },
  { title: "Settings", phase: "Phase 0", description: "Branches, staff, time slots, payment methods." },
];

export default function AdminHomePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Back office</h1>
        <p className="text-muted-foreground">Modules appear here as each build phase is completed.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {UPCOMING.map((m) => (
          <Card key={m.title} className="opacity-80">
            <CardHeader>
              <CardTitle>{m.title}</CardTitle>
              <CardDescription>
                {m.description} <span className="font-medium">({m.phase})</span>
              </CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  );
}
