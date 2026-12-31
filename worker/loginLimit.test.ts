import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clientAddressKey,
  GLOBAL_LIMIT,
  IP_LIMIT,
  recordLoginSuccess,
  reserveLoginAttempt,
  reserveRateLimit,
} from "./loginLimit";

function openDb(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0001_init.sql", "0002_login_attempts_and_category_confirmed.sql"]) {
    sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  }
  const prepare = (sql: string) => ({
    bind: (...args: (string | number)[]) => ({
      first: async () => sqlite.prepare(sql).get(...args) ?? null,
      run: async () => sqlite.prepare(sql).run(...args),
    }),
  });
  return { prepare } as unknown as D1Database;
}

const SECRET = "test-secret";
const START = 1_800_000_000;

describe("login limiter", () => {
  let db: D1Database;
  beforeEach(() => {
    db = openDb();
  });

  it("blocks an address after the limit and lets it back in after the window", async () => {
    for (let i = 0; i < IP_LIMIT.max; i += 1) {
      expect(await reserveLoginAttempt(db, SECRET, "1.2.3.4", START)).toBeNull();
    }
    expect(await reserveLoginAttempt(db, SECRET, "1.2.3.4", START + 10)).toBe(
      IP_LIMIT.windowSeconds - 10
    );
    expect(await reserveLoginAttempt(db, SECRET, "5.6.7.8", START + 10)).toBeNull();
    expect(
      await reserveLoginAttempt(db, SECRET, "1.2.3.4", START + IP_LIMIT.windowSeconds)
    ).toBeNull();
  });

  it("caps guesses spread across many addresses", async () => {
    for (let i = 0; i < GLOBAL_LIMIT.max; i += 1) {
      expect(await reserveLoginAttempt(db, SECRET, `10.0.0.${i}`, START)).toBeNull();
    }
    expect(await reserveLoginAttempt(db, SECRET, "10.0.1.1", START)).toBeGreaterThan(0);
  });

  it("isolates distributed guesses per target so attacking one user does not lock out owner PIN", async () => {
    for (let i = 0; i < GLOBAL_LIMIT.max; i += 1) {
      expect(await reserveLoginAttempt(db, SECRET, `10.0.0.${i}`, START, "account:victim")).toBeNull();
    }
    expect(await reserveLoginAttempt(db, SECRET, "10.0.1.1", START, "account:victim")).toBeGreaterThan(0);
    // Owner PIN and other accounts remain unaffected
    expect(await reserveLoginAttempt(db, SECRET, "10.0.1.2", START, "pin")).toBeNull();
    expect(await reserveLoginAttempt(db, SECRET, "10.0.1.3", START, "account:other")).toBeNull();
  });

  it("rate limits scoped endpoints per IP independently", async () => {
    const limit = { max: 2, windowSeconds: 600 };
    expect(await reserveRateLimit(db, SECRET, "guest", "1.2.3.4", limit, START)).toBeNull();
    expect(await reserveRateLimit(db, SECRET, "guest", "1.2.3.4", limit, START)).toBeNull();
    expect(await reserveRateLimit(db, SECRET, "guest", "1.2.3.4", limit, START + 5)).toBe(595);
    expect(await reserveRateLimit(db, SECRET, "register", "1.2.3.4", limit, START + 5)).toBeNull();
  });

  it("clears the address after a successful login", async () => {
    for (let round = 0; round < 3; round += 1) {
      for (let i = 0; i < IP_LIMIT.max; i += 1) {
        expect(await reserveLoginAttempt(db, SECRET, "1.2.3.4", START)).toBeNull();
      }
      await recordLoginSuccess(db, SECRET, "1.2.3.4");
    }
  });

  it("treats one IPv6 /64 as one client", () => {
    expect(clientAddressKey("2001:db8:1:2:aaaa::1")).toBe(clientAddressKey("2001:db8:1:2:bbbb::9"));
    expect(clientAddressKey("2001:db8::1")).toBe(clientAddressKey("2001:0db8:0:0:5::2"));
    expect(clientAddressKey("2001:db8:1:2::1")).not.toBe(clientAddressKey("2001:db8:1:3::1"));
  });
});
