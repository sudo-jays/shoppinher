/** D-69: short customer tracking tokens (12-char Crockford Base32, ~60 bits). */

import { randomInt } from "node:crypto";

export const TRACKING_TOKEN_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const TRACKING_TOKEN_LENGTH = 12;
export const TRACKING_TOKEN_RE = /^[0-9A-HJKMNP-TV-Z]{12}$/i;

export type TrackerInputKind = "token" | "tracker_url" | "payment_url";

export interface ParsedTrackerInput {
  token: string;
  kind: TrackerInputKind;
}

export function isTrackingToken(value: string | null | undefined): boolean {
  return typeof value === "string" && TRACKING_TOKEN_RE.test(value.trim());
}

/** Normalize scanner/manual input to the canonical uppercase token. */
export function normalizeTrackingToken(value: string | null | undefined): string | null {
  if (!isTrackingToken(value)) return null;
  return (value as string).trim().toUpperCase();
}

/**
 * Generate a 12-character Crockford Base32 token (60 random bits).
 * Mirrors SQL `generate_tracking_token()`; tests inject a deterministic RNG.
 */
export function generateTrackingToken(
  randomIntFn: (min: number, max: number) => number = randomInt,
): string {
  let result = "";
  for (let index = 0; index < TRACKING_TOKEN_LENGTH; index += 1) {
    result += TRACKING_TOKEN_ALPHABET[randomIntFn(0, TRACKING_TOKEN_ALPHABET.length)];
  }
  return result;
}

function tokenFromPath(pathname: string, host: string): ParsedTrackerInput | null {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return null;

  if (segments[0] === "t" && segments[1]) {
    const token = normalizeTrackingToken(decodeURIComponent(segments[1]));
    return token ? { token, kind: "tracker_url" } : null;
  }
  if (segments[0] === "pay" && segments[1]) {
    const token = normalizeTrackingToken(decodeURIComponent(segments[1]));
    return token ? { token, kind: "payment_url" } : null;
  }
  if (host.startsWith("tracker.") && segments.length === 1) {
    const token = normalizeTrackingToken(decodeURIComponent(segments[0]));
    return token ? { token, kind: "tracker_url" } : null;
  }
  return null;
}

/**
 * Parse a tracking token from raw scanner/manual input:
 *  - raw short token (`7KQ4M2X9P3RT`)
 *  - tracker host URL (`https://tracker.shoppinher.app/7KQ4M2X9P3RT`)
 *  - main alias URL (`https://shoppinher.app/t/7KQ4M2X9P3RT`)
 *  - payment alias URL (`https://shoppinher.app/pay/7KQ4M2X9P3RT`)
 */
export function parseTrackerInput(input: string): ParsedTrackerInput | null {
  const raw = input.trim();
  if (!raw) return null;

  const direct = normalizeTrackingToken(raw);
  if (direct) return { token: direct, kind: "token" };

  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      return tokenFromPath(url.pathname, url.hostname.toLowerCase());
    } catch {
      // fall through to path regexes
    }
  }

  const trackerMatch = /tracker\.[^/\s]+\/([^/?#\s]+)/i.exec(raw);
  if (trackerMatch) {
    const token = normalizeTrackingToken(decodeURIComponent(trackerMatch[1]));
    if (token) return { token, kind: "tracker_url" };
  }
  const aliasMatch = /\/(?:t|pay)\/([^/?#\s]+)/i.exec(raw);
  if (aliasMatch) {
    const token = normalizeTrackingToken(decodeURIComponent(aliasMatch[1]));
    if (token) return { token, kind: aliasMatch[0].startsWith("/pay") ? "payment_url" : "tracker_url" };
  }
  return null;
}

/** Build the canonical tracker URL for a token (base has no trailing slash). */
export function buildTrackerUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${token.toUpperCase()}`;
}
