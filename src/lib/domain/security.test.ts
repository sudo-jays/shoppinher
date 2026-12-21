import { describe, expect, it } from "vitest";

import {
  VERIFIED_EMAIL_TTL_MS,
  generateOtpCode,
  hashOtp,
  isValidOtpFormat,
  otpMatches,
  pickClientIp,
  rateLimitEmailKey,
  rateLimitIpKey,
  signVerifiedEmail,
  verifyVerifiedEmailCookie,
} from "./security";

describe("public storefront security helpers", () => {
  it("generates 6-digit OTP codes", () => {
    expect(generateOtpCode(() => 42)).toBe("000042");
    expect(generateOtpCode(() => 999999)).toBe("999999");
    expect(isValidOtpFormat("123456")).toBe(true);
    expect(isValidOtpFormat("12345")).toBe(false);
    expect(isValidOtpFormat("12345a")).toBe(false);
  });

  it("hashes OTP codes with the secret and verifies in constant time", () => {
    const hash = hashOtp("123456", "secret-a");
    expect(hash).toHaveLength(64);
    expect(otpMatches("123456", hash, "secret-a")).toBe(true);
    expect(otpMatches("123456", hash, "secret-b")).toBe(false);
    expect(otpMatches("654321", hash, "secret-a")).toBe(false);
  });

  it("signs and verifies 30-day device cookies", () => {
    const now = 1_700_000_000_000;
    const expires = now + VERIFIED_EMAIL_TTL_MS;
    const cookie = signVerifiedEmail("Buyer@Example.com", expires, "secret");
    expect(verifyVerifiedEmailCookie(cookie, "secret", now)).toBe("buyer@example.com");
    expect(verifyVerifiedEmailCookie(cookie, "wrong-secret", now)).toBeNull();
    expect(verifyVerifiedEmailCookie(cookie, "secret", expires + 1)).toBeNull();
    expect(verifyVerifiedEmailCookie("garbage", "secret", now)).toBeNull();
    expect(verifyVerifiedEmailCookie(null, "secret", now)).toBeNull();
  });

  it("extracts the first forwarded IP and keys rate limits", () => {
    expect(pickClientIp("203.0.113.9, 10.0.0.1")).toBe("203.0.113.9");
    expect(pickClientIp(null)).toBe("unknown");
    expect(rateLimitIpKey("otp", "1.2.3.4")).toBe("otp:ip:1.2.3.4");
    expect(rateLimitEmailKey("otp", " Buyer@Example.com ")).toBe("otp:email:buyer@example.com");
  });
});
