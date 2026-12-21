import { describe, expect, it } from "vitest";

import { extractScanCode } from "./codes";
import {
  buildTrackerUrl,
  generateTrackingToken,
  isTrackingToken,
  normalizeTrackingToken,
  parseTrackerInput,
  TRACKING_TOKEN_ALPHABET,
  TRACKING_TOKEN_LENGTH,
} from "./tracking";

describe("tracking tokens (D-69)", () => {
  it("generates 12-char Crockford Base32 tokens", () => {
    let index = 0;
    const token = generateTrackingToken(() => index++ % TRACKING_TOKEN_ALPHABET.length);
    expect(token).toHaveLength(TRACKING_TOKEN_LENGTH);
    expect(isTrackingToken(token)).toBe(true);
    expect(token).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
  });

  it("does not generate excluded letters I/L/O/U", () => {
    for (let i = 0; i < 200; i += 1) {
      const token = generateTrackingToken();
      expect(token).not.toMatch(/[ILOU]/);
    }
  });

  it("normalizes and validates tokens case-insensitively", () => {
    expect(normalizeTrackingToken("7kq4m2x9p3rt")).toBe("7KQ4M2X9P3RT");
    expect(normalizeTrackingToken("7KQ4M2X9P3R")).toBeNull();
    expect(normalizeTrackingToken("7KQ4M2X9P3RI")).toBeNull(); // I excluded
    expect(normalizeTrackingToken("7KQ4M2X9P3RO")).toBeNull(); // O excluded
  });

  it("parses raw tokens, tracker host URLs, /t/ and /pay/ URLs", () => {
    expect(parseTrackerInput("7kq4m2x9p3rt")).toEqual({
      token: "7KQ4M2X9P3RT",
      kind: "token",
    });
    expect(parseTrackerInput("https://tracker.shoppinher.app/7KQ4M2X9P3RT")).toEqual({
      token: "7KQ4M2X9P3RT",
      kind: "tracker_url",
    });
    expect(parseTrackerInput("https://shoppinher.app/t/7KQ4M2X9P3RT")).toEqual({
      token: "7KQ4M2X9P3RT",
      kind: "tracker_url",
    });
    expect(parseTrackerInput("https://shoppinher.app/pay/7KQ4M2X9P3RT")).toEqual({
      token: "7KQ4M2X9P3RT",
      kind: "payment_url",
    });
    expect(parseTrackerInput("not a token")).toBeNull();
  });

  it("builds canonical tracker URLs", () => {
    expect(buildTrackerUrl("https://tracker.shoppinher.app/", "7kq4m2x9p3rt")).toBe(
      "https://tracker.shoppinher.app/7KQ4M2X9P3RT",
    );
  });

  it("scanner extracts tracker tokens from QR links and raw input", () => {
    expect(extractScanCode("https://tracker.shoppinher.app/7KQ4M2X9P3RT")).toBe("7KQ4M2X9P3RT");
    expect(extractScanCode("https://shoppinher.app/t/7KQ4M2X9P3RT")).toBe("7KQ4M2X9P3RT");
    expect(extractScanCode("7kq4m2x9p3rt")).toBe("7KQ4M2X9P3RT");
    expect(extractScanCode("https://shoppinher.app/q/7KQ4M2X9P3RT")).toBe("7KQ4M2X9P3RT");
    expect(extractScanCode("https://shoppinher.app/q/SL-261221-0001")).toBe("SL-261221-0001");
    expect(extractScanCode("FF-0001-01")).toBe("FF-0001-01");
  });
});
