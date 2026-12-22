/** Pure helpers for safe in-app back navigation and readable destination labels. */

const BACK_FROM_PREFIX = "shx_back_from:";

export const BACK_FROM_KEY_PREFIX = BACK_FROM_PREFIX;

/**
 * Only allow internal absolute paths (not protocol-relative or external URLs)
 * from sessionStorage/query values before using them as a navigation target.
 */
export function safeInternalPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.includes("\0") || /\s/.test(trimmed)) return null;
  return trimmed;
}

const ROUTE_LABELS: readonly [prefix: string, label: string][] = [
  ["/staff/payments", "Payments"],
  ["/staff/orders/new", "New order"],
  ["/staff/orders", "Orders"],
  ["/staff/production/addons", "Add-on stock"],
  ["/staff/production/labels", "Labels & batches"],
  ["/staff/production/stock", "Stock & available units"],
  ["/staff/production", "Production"],
  ["/staff/dispatch", "Dispatch"],
  ["/staff/payouts", "Rider payouts"],
  ["/staff/cash/history", "Cash history"],
  ["/staff/cash/advance", "Cash advances"],
  ["/staff/cash/expense", "Expenses"],
  ["/staff/cash/drawer", "Cash drawer"],
  ["/staff/cash/my-advances", "My advances"],
  ["/staff/cash", "Cash"],
  ["/staff/checklist", "Checklist"],
  ["/staff/transfers", "Transfers"],
  ["/staff/sale", "Sale"],
  ["/staff/scan", "Scan"],
  ["/staff/display", "Production"],
  ["/staff", "Staff portal"],
  ["/admin/storefront/options", "Custom option groups"],
  ["/admin/storefront", "Storefront"],
  ["/admin/products/categories", "Categories"],
  ["/admin/products", "Catalog"],
  ["/admin/materials/forecast", "Materials forecast"],
  ["/admin/materials", "Materials"],
  ["/admin/purchases", "Purchases"],
  ["/admin/riders", "Riders"],
  ["/admin/capacity", "Slot capacity"],
  ["/admin/checklists/board", "Checklist board"],
  ["/admin/checklists", "Checklists"],
  ["/admin/staff", "Staff & access"],
  ["/admin/settings/payments", "Payment methods"],
  ["/admin/settings", "Settings"],
  ["/admin/audit", "Audit log"],
  ["/admin/reports", "Reports"],
  ["/admin", "Admin portal"],
  ["/print/order-form", "Order forms"],
  ["/print/delivery-form", "Delivery forms"],
  ["/print/tags", "Tags"],
  ["/print/receipt", "Receipt"],
  ["/print/sku-labels", "SKU labels"],
  ["/print/unit-labels", "Unit labels"],
  ["/print/payout-slip", "Payout slip"],
  ["/print/transfer-slip", "Transfer slip"],
  ["/print/materials-forecast", "Materials forecast"],
  ["/print", "Print"],
  ["/q", "Order quick view"],
  ["/rider/deliveries", "Deliveries"],
  ["/rider", "Rider portal"],
  ["/my-orders", "Find my orders"],
  ["/faqs", "FAQs"],
  ["/contact", "Contact"],
  ["/about", "About"],
  ["/shop", "Shop"],
];

/** Human-friendly label for a previously visited internal path. */
export function backLabelForPath(path: string, fallback = "Back"): string {
  const pathname = path.split(/[?#]/)[0] || path;
  for (const [prefix, label] of ROUTE_LABELS) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return label;
  }
  return fallback;
}

export function backFromStorageKey(path: string): string {
  return `${BACK_FROM_PREFIX}${path}`;
}
