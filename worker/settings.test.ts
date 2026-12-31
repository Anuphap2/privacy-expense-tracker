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
    is_transfer?: number;
  }> = []
): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of [
    "0001_init.sql",
    "0002_login_attempts_and_category_confirmed.sql",
    "0003_transaction_source.sql",
    "0004_app_settings.sql",
    "0005_multi_user_auth.sql",
    "0006_rules_and_transfers.sql",
  ]) {
    sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  }
  const insert = sqlite.prepare(
    `INSERT INTO transactions (id, user_id, amount, type, category, transaction_date, is_transfer)
     VALUES (?, ?, ?, ?, 'ทั่วไป', ?, ?)`
  );
  initialTransactions.forEach((tx, idx) => {
    insert.run(
      `tx-${idx + 1}`,
      tx.user_id ?? "owner",
      tx.amount,
      tx.type,
      tx.transaction_date,
      tx.is_transfer ?? 0
    );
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

  it("saves, reads, computes remaining_today/monthly/category budgets, and excludes transfers", async () => {
    const { startUtc } = getBangkokTodayRangeUtc();
    const insideToday = new Date(new Date(startUtc).getTime() + 60 * 60 * 1000).toISOString();
    const db = createFakeSettingsD1([
      { amount: 120.5, type: "expense", transaction_date: insideToday },
      { amount: 500, type: "income", transaction_date: insideToday },
      { amount: 9000, type: "expense", transaction_date: insideToday, is_transfer: 1 },
      { user_id: "other-user", amount: 9999, type: "expense", transaction_date: insideToday },
    ]);
    const env = { DB: db } as Env;
    const app = createMountedSettingsApp();

    const initialRes = await app.request("/", { method: "GET" }, env);
    expect(initialRes.status).toBe(200);
    expect(await initialRes.json()).toMatchObject({
      daily_budget: null,
      monthly_budget: null,
      category_budgets: {},
      today_expense: 120.5,
      today_income: 500,
      remaining_today: null,
      month_expense: 120.5,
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
        body: JSON.stringify({
          daily_budget: 300,
          monthly_budget: 10000,
          category_budgets: { อาหาร: 4000, ช้อปปิ้ง: 2000 },
        }),
      },
      env
    );
    expect(setRes.status).toBe(200);
    const body = (await setRes.json()) as {
      daily_budget: number;
      monthly_budget: number;
      remaining_month: number;
      safe_daily_spend: number;
      days_remaining_in_month: number;
      category_budgets: Record<string, number>;
    };
    expect(body).toMatchObject({
      daily_budget: 300,
      monthly_budget: 10000,
      today_expense: 120.5,
      remaining_today: 179.5,
      remaining_month: 9879.5,
      category_budgets: { อาหาร: 4000, ช้อปปิ้ง: 2000 },
    });
    expect(body.safe_daily_spend).toBeGreaterThan(0);

    // Partial update clears daily_budget without clobbering monthly_budget or category_budgets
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
      monthly_budget: 10000,
      category_budgets: { อาหาร: 4000, ช้อปปิ้ง: 2000 },
    });
  });
});
