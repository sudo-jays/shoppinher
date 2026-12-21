/** Pure email template placeholder rendering (FR-EML-*). */

export type TemplatePayload = Record<string, string | number | boolean | null | undefined>;

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** Replace `{{key}}` placeholders; unknown placeholders become empty strings. */
export function renderTemplate(template: string, payload: TemplatePayload): string {
  return template.replace(PLACEHOLDER_RE, (_match, key: string) => {
    const value = payload[key];
    if (value === null || value === undefined) return "";
    return String(value);
  });
}

/** Render a one-line email subject (collapse newlines/extra whitespace). */
export function renderSubject(template: string, payload: TemplatePayload): string {
  return renderTemplate(template, payload).replace(/\s+/g, " ").trim();
}

export function missingPlaceholders(template: string, payload: TemplatePayload): string[] {
  const missing = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    const key = match[1];
    const value = payload[key];
    if (value === null || value === undefined || value === "") missing.add(key);
  }
  return Array.from(missing);
}
