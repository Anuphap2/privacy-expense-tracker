import { describe, expect, it } from "vitest";
import { hashPassword, normalizeUsername, verifyPassword } from "./auth";

describe("auth password hashing & username normalization", () => {
  it("hashes and verifies passwords with PBKDF2-SHA256", async () => {
    const hash = await hashPassword("shiba-secret-123");
    expect(hash.startsWith("pbkdf2$100000$")).toBe(true);
    expect(await verifyPassword("shiba-secret-123", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("normalizes valid usernames and rejects invalid ones", () => {
    expect(normalizeUsername("  Alice_01  ")).toBe("alice_01");
    expect(normalizeUsername("bob.test-9")).toBe("bob.test-9");
    expect(normalizeUsername("ab")).toBeNull();
    expect(normalizeUsername("bad user")).toBeNull();
    expect(normalizeUsername("ชื่อไทย")).toBeNull();
  });
});
