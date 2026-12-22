/** Pure email template placeholder rendering (FR-EML-*). */

export type TemplatePayload = Record<string, string | number | boolean | null | undefined>;

export interface EmailContextOptions {
  trackerUrlForToken?: (token: string) => string;
  siteUrl?: string;
}

/**
 * Build the template context from an outbox payload. Always exposes the
 * customer tracking code (normalized uppercase) when a tracking token exists,
 * and derives the canonical tracking URL if a caller did not pass one.
 */
export function buildEmailContext(
  payload: TemplatePayload,
  options: EmailContextOptions = {},
): TemplatePayload {
  const context: TemplatePayload = { ...payload };
  const rawToken = typeof payload.tracking_token === "string" ? payload.tracking_token.trim() : "";
  const token = rawToken.toUpperCase();
  if (token) {
    if (!context.tracking_code) context.tracking_code = token;
    if (!context.tracking_url && options.trackerUrlForToken) {
      context.tracking_url = options.trackerUrlForToken(token);
    }
  }
  if (!context.site_url && options.siteUrl) {
    context.site_url = options.siteUrl.replace(/\/$/, "");
  }
  return context;
}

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
