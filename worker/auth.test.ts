import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import app from "./index";
import { hashPassword, normalizeUsername, verifyPassword } from "./auth";

function openFullDb(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of [
    "0001_init.sql",
    "0002_login_attempts_and_category_confirmed.sql",
    "0003_transaction_source.sql",
    "0004_app_settings.sql",
    "0005_multi_user_auth.sql",
  ]) {
    sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  }
  const prepare = (sql: string) => ({
    bind: (...args: (string | number | null)[]) => ({
      first: async () => sqlite.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
      run: async () => {
        const res = sqlite.prepare(sql).run(...args);
        return { meta: { changes: Number(res.changes) } };
      },
    }),
  });
  return { prepare } as unknown as D1Database;
}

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

describe("worker API security guards", () => {
  it("blocks cross-site mutating requests and attaches security headers on API responses", async () => {
    const db = openFullDb();
    const env = { DB: db, JWT_SECRET: "test-jwt-secret-123456" } as Env;

    const healthRes = await app.request("https://app.example/api/health", { method: "GET" }, env);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(healthRes.headers.get("x-frame-options")).toBe("DENY");
    expect(healthRes.headers.get("strict-transport-security")).toContain("max-age=31536000");

    const csrfOriginRes = await app.request(
      "https://app.example/api/auth/logout",
      {
        method: "POST",
        headers: { Origin: "https://evil.example" },
      },
      env
    );
    expect(csrfOriginRes.status).toBe(403);

    const csrfFetchSiteRes = await app.request(
      "https://app.example/api/auth/logout",
      {
        method: "POST",
        headers: { "Sec-Fetch-Site": "cross-site" },
      },
      env
    );
    expect(csrfFetchSiteRes.status).toBe(403);

    // Same-origin browser request and native OkHttp request (no Origin header) still succeed
    const sameOriginRes = await app.request(
      "https://app.example/api/auth/logout",
      {
        method: "POST",
        headers: { Origin: "https://app.example", "Sec-Fetch-Site": "same-origin" },
      },
      env
    );
    expect(sameOriginRes.status).toBe(200);

    const nativeRes = await app.request("https://app.example/api/auth/logout", { method: "POST" }, env);
    expect(nativeRes.status).toBe(200);
  });

  it("enforces minimum 8-character password on register while preserving owner PIN login", async () => {
    const db = openFullDb();
    const env = { DB: db, JWT_SECRET: "test-jwt-secret-123456", APP_PASSWORD: "1234" } as Env;

    const shortPw = await app.request(
      "https://app.example/api/auth/register",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "alice", password: "1234" }),
      },
      env
    );
    expect(shortPw.status).toBe(400);

    // Legacy owner PIN login still works even with a short PIN
    const pinLogin = await app.request(
      "https://app.example/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "1234" }),
      },
      env
    );
    expect(pinLogin.status).toBe(200);
    expect(((await pinLogin.json()) as { user: { id: string } }).user.id).toBe("owner");
  });

  it("fails closed with 401 on android-exchange if the referenced user row does not exist", async () => {
    const db = openFullDb();
    const env = { DB: db, JWT_SECRET: "test-jwt-secret-123456" } as Env;
    const code = "a".repeat(32);
    const future = Math.floor(Date.now() / 1000) + 300;
    await db
      .prepare(`INSERT INTO android_auth_codes (code, user_id, expires_at) VALUES (?, ?, ?)`)
      .bind(code, "deleted-user-id", future)
      .run();

    const res = await app.request(
      "https://app.example/api/auth/android-exchange",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      },
      env
    );
    expect(res.status).toBe(401);
  });
});
