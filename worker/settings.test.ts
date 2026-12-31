import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppBindings } from "./auth";
import { getBangkokTodayRangeUtc, settingsRoute } from "./settings";

function createFakeSettingsD1(
  initialTransactions: Array<{
    user_id?: string;
    amount: number;
    type: "income" | "expense";
    transaction_date: string;
  }> = []
): D1Database {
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
  const insert = sqlite.prepare(
    `INSERT INTO transactions (id, user_id, amount, type, category, transaction_date)
     VALUES (?, ?, ?, ?, 'ทั่วไป', ?)`
  );
  initialTransactions.forEach((tx, idx) => {
    insert.run(`tx-${idx + 1}`, tx.user_id ?? "owner", tx.amount, tx.type, tx.transaction_date);
  });

  const db = {
    prepare(sql: string) {
      let bindings: (string | number | null)[] = [];
      const stmt = {
        bind(...args: (string | number | null)[]) {
          bindings = args;
          return stmt;
        },
        async first<T>() {
          return (sqlite.prepare(sql).get(...bindings) as T | undefined) ?? null;
        },
        async all<T>() {
          return { results: sqlite.prepare(sql).all(...bindings) as T[] };
        },
        async run() {
          const res = sqlite.prepare(sql).run(...bindings);
          return { meta: { changes: Number(res.changes) } };
        },
      };
      return stmt;
    },
  };
  return db as unknown as D1Database;
}

function createMountedSettingsApp() {
  const app = new Hono<AppBindings>();
  app.use("*", async (c, next) => {
    c.set("userId", c.req.header("x-test-user") ?? "owner");
    await next();
  });
  app.route("/", settingsRoute);
  return app;
}

describe("settings & daily budget API", () => {
  it("fails closed with 401 when userId is missing from context", async () => {
    const db = createFakeSettingsD1();
    const env = { DB: db } as Env;
    const res = await settingsRoute.request("/", { method: "GET" }, env);
    expect(res.status).toBe(401);
  });

  it("computes Bangkok day range accurately across UTC midnight", () => {
    const range = getBangkokTodayRangeUtc(new Date("2026-12-30T18:00:00.000Z"));
    expect(range.todayDate).toBe("2026-12-31");
    expect(range.startUtc).toBe("2026-12-30T17:00:00.000Z");
    expect(range.endUtc).toBe("2026-12-31T17:00:00.000Z");
  });

  it("saves, reads, computes remaining_today, and clears daily_budget", async () => {
    const { startUtc } = getBangkokTodayRangeUtc();
    const insideToday = new Date(new Date(startUtc).getTime() + 60 * 60 * 1000).toISOString();
    const db = createFakeSettingsD1([
      { amount: 120.5, type: "expense", transaction_date: insideToday },
      { amount: 500, type: "income", transaction_date: insideToday },
      { user_id: "other-user", amount: 9999, type: "expense", transaction_date: insideToday },
    ]);
    const env = { DB: db } as Env;
    const app = createMountedSettingsApp();

    const initialRes = await app.request("/", { method: "GET" }, env);
    expect(initialRes.status).toBe(200);
    expect(await initialRes.json()).toMatchObject({
      daily_budget: null,
      today_expense: 120.5,
      today_income: 500,
      remaining_today: null,
    });

    const invalidRes = await app.request(
      "/",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_budget: -10 }),
      },
      env
    );
    expect(invalidRes.status).toBe(400);

    const setRes = await app.request(
      "/",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_budget: 300 }),
      },
      env
    );
    expect(setRes.status).toBe(200);
    expect(await setRes.json()).toMatchObject({
      daily_budget: 300,
      today_expense: 120.5,
      remaining_today: 179.5,
    });

    const clearRes = await app.request(
      "/",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_budget: null }),
      },
      env
    );
    expect(clearRes.status).toBe(200);
    expect(await clearRes.json()).toMatchObject({
      daily_budget: null,
      remaining_today: null,
    });
  });
});
