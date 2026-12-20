import { describe, expect, it } from "vitest";

import { generateInviteToken, generateSessionToken, hashToken } from "./session-token";

describe("session/invite tokens", () => {
  it("generates URL-safe tokens with at least 128 bits of entropy", () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBeGreaterThanOrEqual(22);
    const invite = generateInviteToken();
    expect(invite).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(invite).not.toBe(token);
  });

  it("hashes deterministically to a 64-char hex digest", () => {
    const token = "example-token";
    const hash = hashToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toBe(hashToken("other-token"));
  });
});
