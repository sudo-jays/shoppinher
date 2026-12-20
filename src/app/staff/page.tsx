import type { Metadata } from "next";

export const metadata: Metadata = { title: "Staff" };

// Big-button home (docs/DESIGN.md FR-STF-01). Buttons are enabled as features ship.
const ACTIONS = [
  { icon: "📷", label: "Scan", phase: "1A" },
  { icon: "🛒", label: "New Sale", phase: "1A" },
  { icon: "📋", label: "Today's Orders", phase: "1A" },
  { icon: "✅", label: "Checklist", phase: "1B" },
  { icon: "💐", label: "Production", phase: "1A" },
  { icon: "💵", label: "Cash", phase: "1B" },
];

export default function StaffHomePage() {
  return (
    <div className="grid grid-cols-2 gap-3">
      {ACTIONS.map((a) => (
        <button
          key={a.label}
          type="button"
          disabled
          className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl bg-muted/60 p-4 text-center ring-1 ring-border disabled:opacity-60"
        >
          <span aria-hidden className="text-4xl">
            {a.icon}
          </span>
          <span className="text-lg font-semibold">{a.label}</span>
          <span className="text-xs text-muted-foreground">Coming in Phase {a.phase}</span>
        </button>
      ))}
    </div>
  );
}
