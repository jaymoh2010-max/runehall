import { describe, expect, it } from "vitest";
import { validateRecoveryEmail } from "../src/server/auth";

describe("recovery email validation", () => {
  it("treats missing and blank values as removal", () => {
    expect(validateRecoveryEmail(undefined)).toBeNull();
    expect(validateRecoveryEmail(null)).toBeNull();
    expect(validateRecoveryEmail("")).toBeNull();
    expect(validateRecoveryEmail("   ")).toBeNull();
  });

  it("trims addresses and lowercases the domain without changing the local part", () => {
    expect(validateRecoveryEmail("  Ada.Lovelace@Example.COM ")).toBe("Ada.Lovelace@example.com");
  });

  it("rejects malformed, oversized, and non-string values", () => {
    expect(() => validateRecoveryEmail("not-an-address")).toThrow(/valid recovery email/i);
    expect(() => validateRecoveryEmail("user@localhost")).not.toThrow();
    expect(() => validateRecoveryEmail("user@")).toThrow(/valid recovery email/i);
    expect(() => validateRecoveryEmail(`${"a".repeat(65)}@example.com`)).toThrow(
      /valid recovery email/i
    );
    expect(() => validateRecoveryEmail(42)).toThrow(/valid recovery email/i);
  });
});
