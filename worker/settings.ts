import { Hono } from "hono";
import type { AppBindings } from "./auth";

const DAILY_BUDGET_KEY = "daily_budget";

export function getBangkokTodayRangeUtc(now: Date = new Date()): {
  todayDate: string;
  startUtc: string;
  endUtc: string;
} {
  const bangkok = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = bangkok.getUTCFullYear();
  const month = String(bangkok.getUTCMonth() + 1).padStart(2, "0");
  const day = String(bangkok.getUTCDate()).padStart(2, "0");
  const todayDate = `${year}-${month}-${day}`;

  const start = new Date(`${todayDate}T00:00:00+07:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

  return {
    todayDate,
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
  };
}

function parseDailyBudget(raw: unknown): number | null | "invalid" {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > 10_000_000) {
    return "invalid";
  }
  return Math.round(raw * 100) / 100;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

async function buildDailyBudgetSnapshot(db: D1Database, userId: string) {
  const settingRow = await db
    .prepare(`SELECT value FROM app_settings WHERE user_id = ? AND key = ? LIMIT 1`)
    .bind(userId, DAILY_BUDGET_KEY)
    .first<{ value: string }>();

  let dailyBudget: number | null = null;
  if (settingRow?.value) {
    const parsed = Number.parseFloat(settingRow.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      dailyBudget = round2(parsed);
    }
  }

  const { todayDate, startUtc, endUtc } = getBangkokTodayRangeUtc();
  const currentMonth = todayDate.slice(0, 7);
  const [yStr, mStr] = currentMonth.split("-");
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const monthStartUtc = new Date(`${currentMonth}-01T00:00:00+07:00`).toISOString();
  const monthEndUtc = new Date(`${nextY}-${String(nextM).padStart(2, "0")}-01T00:00:00+07:00`).toISOString();

  // Single month query feeds BOTH today's budget widget and the monthly summary widget
  const { results } = await db
    .prepare(
      `SELECT amount, type, transaction_date FROM transactions
       WHERE user_id = ? AND transaction_date >= ? AND transaction_date < ?`
    )
    .bind(userId, monthStartUtc, monthEndUtc)
    .all<{ amount: number; type: "income" | "expense"; transaction_date: string }>();

  let todayExpense = 0;
  let todayIncome = 0;
  let todayCount = 0;
  let monthExpense = 0;
  let monthIncome = 0;
  for (const row of results) {
    if (row.type === "income") {
      monthIncome += row.amount;
    } else {
      monthExpense += row.amount;
    }
    if (row.transaction_date >= startUtc && row.transaction_date < endUtc) {
      todayCount += 1;
      if (row.type === "income") {
        todayIncome += row.amount;
      } else {
        todayExpense += row.amount;
      }
    }
  }

  const roundedTodayExpense = round2(todayExpense);
  const roundedTodayIncome = round2(todayIncome);
  const roundedMonthExpense = round2(monthExpense);
  const roundedMonthIncome = round2(monthIncome);
  const remainingToday = dailyBudget !== null ? round2(dailyBudget - roundedTodayExpense) : null;

  return {
    daily_budget: dailyBudget,
    today_date: todayDate,
    today_expense: roundedTodayExpense,
    today_income: roundedTodayIncome,
    today_count: todayCount,
    remaining_today: remainingToday,
    current_month: currentMonth,
    month_expense: roundedMonthExpense,
    month_income: roundedMonthIncome,
    month_balance: round2(roundedMonthIncome - roundedMonthExpense),
    month_count: results.length,
  };
}

export const settingsRoute = new Hono<AppBindings>();

settingsRoute.use("*", async (c, next) => {
  if (!c.get("userId")) {
    return c.json({ error: "กรุณาเข้าสู่ระบบก่อนใช้งาน", code: "UNAUTHORIZED" }, 401);
  }
  await next();
});

settingsRoute.get("/", async (c) => {
  const userId = c.get("userId");
  const snapshot = await buildDailyBudgetSnapshot(c.env.DB, userId);
  return c.json(snapshot);
});

settingsRoute.put("/", async (c) => {
  const userId = c.get("userId");
  let body: Record<string, unknown>;
  try {
    body = await c.req.json<Record<string, unknown>>();
  } catch {
    return c.json({ error: "ข้อมูล JSON ไม่ถูกต้อง" }, 400);
  }

  const dailyBudget = parseDailyBudget(body.daily_budget);
  if (dailyBudget === "invalid") {
    return c.json({ error: "กรุณาระบุงบต่อวันที่มากกว่า 0 บาท (ไม่เกิน 10,000,000)" }, 400);
  }

  if (dailyBudget === null) {
    await c.env.DB.prepare(`DELETE FROM app_settings WHERE user_id = ? AND key = ?`)
      .bind(userId, DAILY_BUDGET_KEY)
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO app_settings (user_id, key, value, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    )
      .bind(userId, DAILY_BUDGET_KEY, String(dailyBudget))
      .run();
  }

  console.log(JSON.stringify({ event: "daily_budget_updated", dailyBudget }));
  const snapshot = await buildDailyBudgetSnapshot(c.env.DB, userId);
  return c.json(snapshot);
});
