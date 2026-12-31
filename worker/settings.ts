import { Hono } from "hono";
import type { AppBindings } from "./auth";

const DAILY_BUDGET_KEY = "daily_budget";
const MONTHLY_BUDGET_KEY = "monthly_budget";
const CATEGORY_BUDGETS_KEY = "category_budgets";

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

function parseBudgetAmount(raw: unknown, max: number): number | null | "invalid" {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > max) {
    return "invalid";
  }
  return Math.round(raw * 100) / 100;
}

function parseCategoryBudgets(raw: unknown): Record<string, number> | "invalid" {
  if (raw === null || raw === undefined) {
    return {};
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return "invalid";
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 30) {
    return "invalid";
  }
  const cleaned: Record<string, number> = {};
  for (const [key, val] of entries) {
    const cleanKey = key.trim();
    if (!cleanKey || cleanKey.length > 50) {
      return "invalid";
    }
    if (val === null || val === undefined || val === "" || val === 0) {
      continue;
    }
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 100_000_000) {
      return "invalid";
    }
    cleaned[cleanKey] = Math.round(val * 100) / 100;
  }
  return cleaned;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

async function buildDailyBudgetSnapshot(db: D1Database, userId: string) {
  const { todayDate, startUtc, endUtc } = getBangkokTodayRangeUtc();
  const currentMonth = todayDate.slice(0, 7);
  const [yStr, mStr, dStr] = todayDate.split("-");
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  const dayOfMonth = Number.parseInt(dStr, 10);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysRemainingInMonth = Math.max(1, daysInMonth - dayOfMonth + 1);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const monthStartUtc = new Date(`${currentMonth}-01T00:00:00+07:00`).toISOString();
  const monthEndUtc = new Date(`${nextY}-${String(nextM).padStart(2, "0")}-01T00:00:00+07:00`).toISOString();

  // Single SQL aggregate query feeds daily budget, monthly budget/safe-to-spend, and Android widgets
  const [{ results: settingRows }, totals] = await Promise.all([
    db
      .prepare(
        `SELECT key, value FROM app_settings
         WHERE user_id = ? AND key IN (?, ?, ?)`
      )
      .bind(userId, DAILY_BUDGET_KEY, MONTHLY_BUDGET_KEY, CATEGORY_BUDGETS_KEY)
      .all<{ key: string; value: string }>(),
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN COALESCE(is_transfer, 0) = 0 AND type = 'income' THEN amount ELSE 0 END), 0) AS month_income,
           COALESCE(SUM(CASE WHEN COALESCE(is_transfer, 0) = 0 AND type != 'income' THEN amount ELSE 0 END), 0) AS month_expense,
           COALESCE(SUM(CASE WHEN COALESCE(is_transfer, 0) = 0 THEN 1 ELSE 0 END), 0) AS month_count,
           COALESCE(SUM(CASE WHEN COALESCE(is_transfer, 0) = 0 AND transaction_date >= ? AND transaction_date < ? AND type = 'income' THEN amount ELSE 0 END), 0) AS today_income,
           COALESCE(SUM(CASE WHEN COALESCE(is_transfer, 0) = 0 AND transaction_date >= ? AND transaction_date < ? AND type != 'income' THEN amount ELSE 0 END), 0) AS today_expense,
           COALESCE(SUM(CASE WHEN COALESCE(is_transfer, 0) = 0 AND transaction_date >= ? AND transaction_date < ? THEN 1 ELSE 0 END), 0) AS today_count
         FROM transactions
         WHERE user_id = ? AND transaction_date >= ? AND transaction_date < ?`
      )
      .bind(
        startUtc,
        endUtc,
        startUtc,
        endUtc,
        startUtc,
        endUtc,
        userId,
        monthStartUtc,
        monthEndUtc
      )
      .first<{
        month_income: number;
        month_expense: number;
        month_count: number;
        today_income: number;
        today_expense: number;
        today_count: number;
      }>(),
  ]);

  const settingsMap = new Map(settingRows.map((r) => [r.key, r.value]));

  let dailyBudget: number | null = null;
  const rawDaily = settingsMap.get(DAILY_BUDGET_KEY);
  if (rawDaily) {
    const parsed = Number.parseFloat(rawDaily);
    if (Number.isFinite(parsed) && parsed > 0) {
      dailyBudget = round2(parsed);
    }
  }

  let monthlyBudget: number | null = null;
  const rawMonthly = settingsMap.get(MONTHLY_BUDGET_KEY);
  if (rawMonthly) {
    const parsed = Number.parseFloat(rawMonthly);
    if (Number.isFinite(parsed) && parsed > 0) {
      monthlyBudget = round2(parsed);
    }
  }

  let categoryBudgets: Record<string, number> = {};
  const rawCatBudgets = settingsMap.get(CATEGORY_BUDGETS_KEY);
  if (rawCatBudgets) {
    try {
      const parsed = parseCategoryBudgets(JSON.parse(rawCatBudgets));
      if (parsed !== "invalid") {
        categoryBudgets = parsed;
      }
    } catch {
      categoryBudgets = {};
    }
  }

  const roundedTodayExpense = round2(Number(totals?.today_expense ?? 0));
  const roundedTodayIncome = round2(Number(totals?.today_income ?? 0));
  const todayCount = Number(totals?.today_count ?? 0);
  const roundedMonthExpense = round2(Number(totals?.month_expense ?? 0));
  const roundedMonthIncome = round2(Number(totals?.month_income ?? 0));
  const monthCount = Number(totals?.month_count ?? 0);
  const remainingToday = dailyBudget !== null ? round2(dailyBudget - roundedTodayExpense) : null;
  const remainingMonth = monthlyBudget !== null ? round2(monthlyBudget - roundedMonthExpense) : null;
  const safeDailySpend =
    remainingMonth !== null ? Math.max(0, round2(remainingMonth / daysRemainingInMonth)) : null;

  return {
    daily_budget: dailyBudget,
    monthly_budget: monthlyBudget,
    category_budgets: categoryBudgets,
    today_date: todayDate,
    today_expense: roundedTodayExpense,
    today_income: roundedTodayIncome,
    today_count: todayCount,
    remaining_today: remainingToday,
    current_month: currentMonth,
    month_expense: roundedMonthExpense,
    month_income: roundedMonthIncome,
    month_balance: round2(roundedMonthIncome - roundedMonthExpense),
    month_count: monthCount,
    remaining_month: remainingMonth,
    days_remaining_in_month: daysRemainingInMonth,
    safe_daily_spend: safeDailySpend,
  };
}

async function upsertOrDeleteSetting(db: D1Database, userId: string, key: string, value: string | null) {
  if (value === null) {
    await db
      .prepare(`DELETE FROM app_settings WHERE user_id = ? AND key = ?`)
      .bind(userId, key)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO app_settings (user_id, key, value, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      )
      .bind(userId, key, value)
      .run();
  }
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

  const hasDaily = Object.prototype.hasOwnProperty.call(body, "daily_budget");
  const hasMonthly = Object.prototype.hasOwnProperty.call(body, "monthly_budget");
  const hasCategories = Object.prototype.hasOwnProperty.call(body, "category_budgets");

  if (!hasDaily && !hasMonthly && !hasCategories) {
    return c.json({ error: "ไม่พบค่าตั้งงบที่ต้องการบันทึก" }, 400);
  }

  const ops: Array<() => Promise<void>> = [];

  if (hasDaily) {
    const dailyBudget = parseBudgetAmount(body.daily_budget, 10_000_000);
    if (dailyBudget === "invalid") {
      return c.json({ error: "กรุณาระบุงบต่อวันที่มากกว่า 0 บาท (ไม่เกิน 10,000,000)" }, 400);
    }
    ops.push(() =>
      upsertOrDeleteSetting(c.env.DB, userId, DAILY_BUDGET_KEY, dailyBudget === null ? null : String(dailyBudget))
    );
  }

  if (hasMonthly) {
    const monthlyBudget = parseBudgetAmount(body.monthly_budget, 100_000_000);
    if (monthlyBudget === "invalid") {
      return c.json({ error: "กรุณาระบุงบรายเดือนที่มากกว่า 0 บาท (ไม่เกิน 100,000,000)" }, 400);
    }
    ops.push(() =>
      upsertOrDeleteSetting(
        c.env.DB,
        userId,
        MONTHLY_BUDGET_KEY,
        monthlyBudget === null ? null : String(monthlyBudget)
      )
    );
  }

  if (hasCategories) {
    const categoryBudgets = parseCategoryBudgets(body.category_budgets);
    if (categoryBudgets === "invalid") {
      return c.json({ error: "รูปแบบงบตามหมวดไม่ถูกต้อง" }, 400);
    }
    const serialized = Object.keys(categoryBudgets).length > 0 ? JSON.stringify(categoryBudgets) : null;
    ops.push(() => upsertOrDeleteSetting(c.env.DB, userId, CATEGORY_BUDGETS_KEY, serialized));
  }

  for (const op of ops) {
    await op();
  }

  console.log(JSON.stringify({ event: "budget_settings_updated", hasDaily, hasMonthly, hasCategories }));
  const snapshot = await buildDailyBudgetSnapshot(c.env.DB, userId);
  return c.json(snapshot);
});
