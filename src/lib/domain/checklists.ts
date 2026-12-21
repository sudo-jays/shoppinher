/** Pure checklist helpers (FR-STF-03..06, DESIGN §7.12). */

export const CHECKLIST_ROLES = ["owner", "cashier", "florist"] as const;

export const CHECKLIST_SECTIONS = ["opening", "during", "closing"] as const;
export type ChecklistSection = (typeof CHECKLIST_SECTIONS)[number];

export const CHECKLIST_SECTION_LABELS: Record<ChecklistSection, string> = {
  opening: "Opening",
  during: "During the day",
  closing: "Closing",
};

export function isChecklistSection(value: string): value is ChecklistSection {
  return (CHECKLIST_SECTIONS as readonly string[]).includes(value);
}

export const CHECKLIST_AUTO_RULES = [
  "cash_session_opened",
  "cash_session_closed",
  "no_pending_verifications",
  "todays_tags_printed",
  "riders_paid_today",
  "no_unacknowledged_advances",
  "wastage_logged_today",
] as const;

export type ChecklistAutoRule = (typeof CHECKLIST_AUTO_RULES)[number];

export const CHECKLIST_AUTO_RULE_LABELS: Record<ChecklistAutoRule, string> = {
  cash_session_opened: "Cash drawer opened today",
  cash_session_closed: "Cash drawer closed today",
  no_pending_verifications: "No payments or remittances waiting for verification",
  todays_tags_printed: "Order tags printed today",
  riders_paid_today: "Rider payout recorded today",
  no_unacknowledged_advances: "No cash advances waiting for acknowledgement",
  wastage_logged_today: "Wastage logged today",
};

export function isChecklistAutoRule(value: string): value is ChecklistAutoRule {
  return (CHECKLIST_AUTO_RULES as readonly string[]).includes(value);
}

export function checklistAutoRuleLabel(rule: string | null | undefined): string | null {
  if (!rule || !isChecklistAutoRule(rule)) return null;
  return CHECKLIST_AUTO_RULE_LABELS[rule];
}

export function checklistSectionLabel(section: string): string {
  return isChecklistSection(section) ? CHECKLIST_SECTION_LABELS[section] : section;
}

/** Completion % rounded to 2 decimals, matching SQL `checklist_recalc_run`. */
export function checklistCompletionPct(totalItems: number, checkedItems: number): number {
  if (!Number.isFinite(totalItems) || totalItems <= 0) return 0;
  const checked = Number.isFinite(checkedItems) ? Math.min(Math.max(checkedItems, 0), totalItems) : 0;
  return Math.round((checked * 10000) / totalItems) / 100;
}

/** Safe internal module link for a checklist item (never external/protocol-relative). */
export function safeChecklistLinkPath(value: string | null | undefined): string | null {
  const path = (value ?? "").trim();
  if (!path) return null;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (/\s/.test(path)) return null;
  return path;
}
