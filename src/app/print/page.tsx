import Link from "next/link";

import { BackButton } from "@/components/back-button";
import { requireWorkingBranch } from "@/lib/auth/session";

export const instant = false;

const PRINT_LINKS = [
  {
    href: "/staff/production",
    title: "Print by batch",
    description: "Order tags and production order forms by fulfillment date + time slot.",
  },
  {
    href: "/staff/dispatch?view=day",
    title: "Delivery forms & rider stubs",
    description: "Bulk print delivery forms by date and batch from the Dispatch day schedule.",
  },
  {
    href: "/staff/orders",
    title: "Order receipts & single forms",
    description: "Open an order to print its receipt, order form, tags and delivery form.",
  },
  {
    href: "/staff/transfers",
    title: "Transfer slips",
    description: "Print a stock transfer slip from a transfer record.",
  },
];

export default async function PrintPage() {
  const { branch } = await requireWorkingBranch();
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-10">
      <BackButton href="/staff" label="Home" />
      <div>
        <h1 className="font-heading text-2xl font-semibold">Print center</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · printed documents are logged and reprints are marked.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        {PRINT_LINKS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="min-h-16 rounded-2xl border border-border bg-card p-4 shadow-sm transition-colors hover:bg-secondary"
          >
            <p className="font-semibold">{item.title}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{item.description}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
