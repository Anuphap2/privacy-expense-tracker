import { describe, expect, it } from "vitest";
import { getBangkokTodayRangeUtc, settingsRoute } from "./settings";

function createFakeSettingsD1(
  initialTransactions: Array<{
    user_id?: string;
    amount: number;
    type: "income" | "expense";
    transaction_date: string;
  }> = []
): D1Database {
  const settings = new Map<string, string>();
  const transactions = initialTransactions.map((t) => ({ ...t, user_id: t.user_id ?? "owner" }));

  const db = {
    prepare(sql: string) {
      let bindings: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          bindings = args;
          return stmt;
        },
        async first<T>() {
          if (sql.includes("FROM app_settings")) {
            const [userId, key] = bindings as [string, string];
            const val = settings.get(`${userId}:${key}`);
            return (val !== undefined ? { value: val } : null) as T | null;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes("FROM transactions")) {
            const [userId, start, end] = bindings as [string, string, string];
            return {
              results: transactions.filter(
                (t) => t.user_id === userId && t.transaction_date >= start && t.transaction_date < end
              ) as T[],
            };
          }
          return { results: [] as T[] };
        },
        async run() {
          if (sql.startsWith("INSERT INTO app_settings")) {
            const [userId, key, value] = bindings as [string, string, string];
            settings.set(`${userId}:${key}`, value);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM app_settings")) {
            const [userId, key] = bindings as [string, string];
            const deleted = settings.delete(`${userId}:${key}`) ? 1 : 0;
            return { meta: { changes: deleted } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };
  return db as unknown as D1Database;
}

import { Hono } from "hono";
import type { AppBindings } from "./auth";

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
