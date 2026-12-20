import { describe, expect, it } from "vitest";

import { hashPassword, validatePassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("hashes and verifies a password with scrypt", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(hash.split("$")).toHaveLength(6);
    await expect(verifyPassword("correct horse battery", hash)).resolves.toBe(true);
    await expect(verifyPassword("wrong password", hash)).resolves.toBe(false);
  });

  it("uses a fresh salt each time", async () => {
    const a = await hashPassword("same password");
    const b = await hashPassword("same password");
    expect(a).not.toBe(b);
    await expect(verifyPassword("same password", a)).resolves.toBe(true);
    await expect(verifyPassword("same password", b)).resolves.toBe(true);
  });

  it("handles unicode and spaces", async () => {
    const password = "  ₱flower-power-🌸  ";
    const hash = await hashPassword(password);
    await expect(verifyPassword(password, hash)).resolves.toBe(true);
    await expect(verifyPassword("flower-power", hash)).resolves.toBe(false);
  });

  it("rejects missing or malformed hashes", async () => {
    await expect(verifyPassword("x", null)).resolves.toBe(false);
    await expect(verifyPassword("x", "")).resolves.toBe(false);
    await expect(verifyPassword("x", "not-a-hash")).resolves.toBe(false);
    await expect(verifyPassword("x", "sha256$abc$def")).resolves.toBe(false);
    await expect(verifyPassword("x", "scrypt$a$8$1$c2FsdA$aGFzaA")).resolves.toBe(false);
  });

  it("rejects empty passwords when hashing", async () => {
    await expect(hashPassword("")).rejects.toThrow();
  });
});

describe("validatePassword", () => {
  it("accepts passwords of at least 8 characters", () => {
    expect(validatePassword("12345678")).toBeNull();
    expect(validatePassword("temp-pass-123")).toBeNull();
  });

  it("rejects short, blank, or oversized passwords", () => {
    expect(validatePassword("short")).toMatch(/at least 8/);
    expect(validatePassword("        ")).not.toBeNull();
    expect(validatePassword("x".repeat(201))).toMatch(/at most 200/);
  });
});
