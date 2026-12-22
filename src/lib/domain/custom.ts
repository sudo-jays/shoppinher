/** Pure rules for custom order requests (FR-CUS-01..06). */

/** Size tiers offered by "Build your own"; mirrors SQL place_custom_request validation. */
export const CUSTOM_SIZE_TIERS = ["Small", "Medium", "Large", "Extra Large"] as const;
export type CustomSizeTier = (typeof CUSTOM_SIZE_TIERS)[number];

export const MAX_CUSTOM_QTY = 20;
export const MAX_CUSTOM_NOTES = 1000;
export const MAX_CUSTOM_REFERENCE_FILES = 4;

export function isCustomSizeTier(value: string): value is CustomSizeTier {
  return (CUSTOM_SIZE_TIERS as readonly string[]).includes(value);
}

export function normalizeCustomSizeTier(value: string | null | undefined): CustomSizeTier | null {
  if (!value) return null;
  const trimmed = value.trim();
  return isCustomSizeTier(trimmed) ? trimmed : null;
}

export interface CustomOptionGroupForValidation {
  id: string;
  name: string;
  input_type: "single" | "multi";
  is_required: boolean;
  option_ids: string[];
}

/**
 * Validate customer option picks against the active option groups.
 * Every required group needs at least one option; single-choice groups may
 * select at most one option; unknown/duplicate picks are rejected.
 */
export function validateCustomOptionSelection(
  groups: readonly CustomOptionGroupForValidation[],
  selectedOptionIds: readonly string[],
): string | null {
  const unique = new Set<string>();
  for (const id of selectedOptionIds) {
    if (unique.has(id)) return "You selected the same option twice.";
    unique.add(id);
  }
  const optionToGroup = new Map<string, CustomOptionGroupForValidation>();
  for (const group of groups) {
    for (const optionId of group.option_ids) optionToGroup.set(optionId, group);
  }
  const counts = new Map<string, number>();
  for (const optionId of unique) {
    const group = optionToGroup.get(optionId);
    if (!group) return "One of the selected options is no longer available.";
    counts.set(group.id, (counts.get(group.id) ?? 0) + 1);
  }
  for (const group of groups) {
    const count = counts.get(group.id) ?? 0;
    if (group.is_required && count === 0) {
      return `Choose an option for ${group.name}.`;
    }
    if (group.input_type === "single" && count > 1) {
      return `Choose only one option for ${group.name}.`;
    }
  }
  return null;
}

export function validateCustomQty(qty: number): boolean {
  return Number.isInteger(qty) && qty > 0 && qty <= MAX_CUSTOM_QTY;
}
