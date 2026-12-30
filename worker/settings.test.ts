import { describe, expect, it } from "vitest";
import { getBangkokTodayRangeUtc, settingsRoute } from "./settings";

function createFakeSettingsD1(initialTransactions: Array<{ amount: number; type: "income" | "expense"; transaction_date: string }> = []): D1Database {
  const settings = new Map<string, string>();
  const transactions = [...initialTransactions];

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
            const [key] = bindings as [string];
            const val = settings.get(key);
            return (val !== undefined ? { value: val } : null) as T | null;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes("FROM transactions")) {
            const [start, end] = bindings as [string, string];
            return {
              results: transactions.filter(
                (t) => t.transaction_date >= start && t.transaction_date < end
              ) as T[],
            };
          }
          return { results: [] as T[] };
        },
        async run() {
          if (sql.startsWith("INSERT INTO app_settings")) {
            const [key, value] = bindings as [string, string];
            settings.set(key, value);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM app_settings")) {
            const [key] = bindings as [string];
            const deleted = settings.delete(key) ? 1 : 0;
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

describe("settings & daily budget API", () => {
  it("computes Bangkok day range accurately across UTC midnight", () => {
    // 2026-12-30T18:00:00Z is 2026-12-31 01:00:00+07:00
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
    ]);
    const env = { DB: db } as Env;

    const initialRes = await settingsRoute.request("/", { method: "GET" }, env);
    expect(initialRes.status).toBe(200);
    expect(await initialRes.json()).toMatchObject({
      daily_budget: null,
      today_expense: 120.5,
      today_income: 500,
      remaining_today: null,
    });

    const invalidRes = await settingsRoute.request(
      "/",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_budget: -10 }),
      },
      env
    );
    expect(invalidRes.status).toBe(400);

    const setRes = await settingsRoute.request(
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

    const clearRes = await settingsRoute.request(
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
