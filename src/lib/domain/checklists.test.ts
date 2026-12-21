import { describe, expect, it } from "vitest";

import {
  CHECKLIST_AUTO_RULES,
  CHECKLIST_AUTO_RULE_LABELS,
  CHECKLIST_SECTIONS,
  CHECKLIST_SECTION_LABELS,
  checklistAutoRuleLabel,
  checklistCompletionPct,
  checklistSectionLabel,
  isChecklistAutoRule,
  isChecklistSection,
  safeChecklistLinkPath,
} from "./checklists";

describe("checklist domain helpers", () => {
  it("covers the three sections and seven v1 auto rules", () => {
    expect(CHECKLIST_SECTIONS).toEqual(["opening", "during", "closing"]);
    expect(CHECKLIST_SECTIONS.every((section) => Boolean(CHECKLIST_SECTION_LABELS[section]))).toBe(
      true,
    );
    expect(CHECKLIST_AUTO_RULES).toEqual([
      "cash_session_opened",
      "cash_session_closed",
      "no_pending_verifications",
      "todays_tags_printed",
      "riders_paid_today",
      "no_unacknowledged_advances",
      "wastage_logged_today",
    ]);
    expect(CHECKLIST_AUTO_RULES.every((rule) => Boolean(CHECKLIST_AUTO_RULE_LABELS[rule]))).toBe(
      true,
    );
  });

  it("recognises sections and auto rules safely", () => {
    expect(isChecklistSection("opening")).toBe(true);
    expect(isChecklistSection("midday")).toBe(false);
    expect(checklistSectionLabel("closing")).toBe("Closing");
    expect(checklistSectionLabel("other")).toBe("other");
    expect(isChecklistAutoRule("cash_session_closed")).toBe(true);
    expect(isChecklistAutoRule("unknown")).toBe(false);
    expect(checklistAutoRuleLabel("riders_paid_today")).toBe("Rider payout recorded today");
    expect(checklistAutoRuleLabel(null)).toBeNull();
    expect(checklistAutoRuleLabel("nope")).toBeNull();
  });

  it("calculates completion percentage with centavo-style rounding", () => {
    expect(checklistCompletionPct(0, 0)).toBe(0);
    expect(checklistCompletionPct(4, 1)).toBe(25);
    expect(checklistCompletionPct(3, 1)).toBe(33.33);
    expect(checklistCompletionPct(3, 2)).toBe(66.67);
    expect(checklistCompletionPct(4, 9)).toBe(100);
    expect(checklistCompletionPct(4, -1)).toBe(0);
  });

  it("only allows safe internal checklist link paths", () => {
    expect(safeChecklistLinkPath("/staff/cash/drawer")).toBe("/staff/cash/drawer");
    expect(safeChecklistLinkPath(" /staff/orders ")).toBe("/staff/orders");
    expect(safeChecklistLinkPath("")).toBeNull();
    expect(safeChecklistLinkPath(null)).toBeNull();
    expect(safeChecklistLinkPath("https://example.com")).toBeNull();
    expect(safeChecklistLinkPath("//evil.example")).toBeNull();
    expect(safeChecklistLinkPath("/staff/a b")).toBeNull();
  });
});
