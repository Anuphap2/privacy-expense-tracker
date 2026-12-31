import { Hono } from "hono";
import type { AppBindings } from "./auth";

interface TransactionRow {
  id: string;
  amount: number;
  type: "income" | "expense";
  category: string;
  note: string | null;
  slip_hash: string | null;
  source?: string | null;
  transaction_date: string;
  created_at: string;
  category_confirmed: number;
}

const MONTH_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;
const YEAR_REGEX = /^(\d{4})$/;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;
const THAI_SHORT_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];
export const SEMANTIC_DEDUP_WINDOW_MS = 3 * 60 * 1000;
/** A slip saved longer ago than this is no longer part of the current run of transfers. */
export const SLIP_REIMPORT_AGE_MS = 10 * 60 * 1000;

const GENERIC_SLIP_NOTE_REGEX =
  /^(?:สลิป(?:\s+.+)?|แจ้งเตือน(?:\s+.+)?|เงินเข้า(?:\s*\([^)]+\))?|โอนเงิน(?:สำเร็จ)?)$/i;
const COUNTERPARTY_PREFIX_REGEX = /^(?:โอนให้|รับเงินจาก|ไปยัง|จาก)\s+/i;
const HONORIFIC_PREFIX_REGEX =
  /^(?:นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|บจก\.?|บมจ\.?|หจก\.?|บริษัท|ร้าน|mr\.?|mrs\.?|ms\.?|miss)\s*/i;

export function extractCounterpartyKey(note: string | null | undefined): string | null {
  if (!note) return null;
  const trimmed = note.trim();
  if (!trimmed || GENERIC_SLIP_NOTE_REGEX.test(trimmed)) {
    return null;
  }
  const withoutPrefix = trimmed.replace(COUNTERPARTY_PREFIX_REGEX, "").trim();
  const withoutMemo = withoutPrefix.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const withoutHonorific = withoutMemo.replace(HONORIFIC_PREFIX_REGEX, "").trim();
  const compact = withoutHonorific
    .toLowerCase()
    .replace(/[\s._\-–—,:;'"/\\()]+/g, "");
  return compact.length >= 2 ? compact : null;
}

/**
 * Semantic duplicate check for auto-captured slips/notifications that share exact type + amount
 * within SEMANTIC_DEDUP_WINDOW_MS even when their slip_hash differs across sources
 * (e.g. Android bank notification vs Android folder OCR vs Web OCR).
 */
export function isLikelyDuplicateSlipNote(
  existingNote: string | null | undefined,
  incomingNote: string | null | undefined
): boolean {
  const existingKey = extractCounterpartyKey(existingNote);
  const incomingKey = extractCounterpartyKey(incomingNote);
  if (!existingKey || !incomingKey) {
    return true;
  }
  return (
    existingKey === incomingKey ||
    existingKey.includes(incomingKey) ||
    incomingKey.includes(existingKey)
  );
}

function getCurrentBangkokMonth(): string {
  const now = new Date();
  const bangkok = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = bangkok.getUTCFullYear();
  const month = String(bangkok.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function getBangkokYearRangeUtc(yearParam: string): { year: number; startUtc: string; endUtc: string } | null {
  const match = yearParam.match(YEAR_REGEX);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  if (year < 2000 || year > 2100) return null;
  const start = new Date(`${year}-01-01T00:00:00+07:00`);
  const end = new Date(`${year + 1}-01-01T00:00:00+07:00`);
  return {
    year,
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
  };
}

function toBangkokDateParts(isoDate: string): { year: number; month: number; day: number } | null {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  const bangkok = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
  return {
    year: bangkok.getUTCFullYear(),
    month: bangkok.getUTCMonth() + 1,
    day: bangkok.getUTCDate(),
  };
}

function getBangkokMonthRangeUtc(monthParam: string): { startUtc: string; endUtc: string } | null {
  const match = monthParam.match(MONTH_REGEX);
  if (!match) {
    return null;
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;

  const start = new Date(`${year}-${String(month).padStart(2, "0")}-01T00:00:00+07:00`);
  const end = new Date(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+07:00`);

  return {
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
  };
}

function parseAmount(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > 100_000_000) {
    return null;
  }
  return Math.round(raw * 100) / 100;
}

function parseType(raw: unknown): "income" | "expense" | null {
  if (raw === "income" || raw === "expense") {
    return raw;
  }
  return null;
}

function parseCategory(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 50) {
    return null;
  }
  return trimmed;
}

/** Returns undefined when the field was not sent and null when it is not a boolean. */
function parseConfirmed(raw: unknown): 0 | 1 | undefined | null {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== "boolean") {
    return null;
  }
  return raw ? 1 : 0;
}

function parseNote(raw: unknown): string | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return null;
  }
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.slice(0, 300);
}

function parseIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) {
    return null;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function parseSlipHash(raw: unknown): string | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") {
    return null;
  }
  if (typeof raw !== "string") {
    return "invalid";
  }
  const cleaned = raw.trim().toLowerCase();
  if (!SHA256_HEX_REGEX.test(cleaned)) {
    return "invalid";
  }
  return cleaned;
}

function parseSource(raw: unknown, slipHash: string | null): "notification" | "slip" | null {
  if (raw === "notification" || raw === "slip") {
    return raw;
  }
  return slipHash ? "slip" : null;
}

export const transactionsRoute = new Hono<AppBindings>();

transactionsRoute.use("*", async (c, next) => {
  if (!c.get("userId")) {
    return c.json({ error: "กรุณาเข้าสู่ระบบก่อนใช้งาน", code: "UNAUTHORIZED" }, 401);
  }
  await next();
});

transactionsRoute.get("/", async (c) => {
  const userId = c.get("userId");
  const month = c.req.query("month") || getCurrentBangkokMonth();
  const range = getBangkokMonthRangeUtc(month);
  if (!range) {
    return c.json({ error: "รูปแบบเดือนไม่ถูกต้อง (ต้องเป็น YYYY-MM)" }, 400);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at, category_confirmed
     FROM transactions
     WHERE user_id = ? AND transaction_date >= ? AND transaction_date < ?
     ORDER BY transaction_date DESC, created_at DESC`
  )
    .bind(userId, range.startUtc, range.endUtc)
    .all<TransactionRow>();

  let income = 0;
  let expense = 0;
  for (const row of results) {
    if (row.type === "income") {
      income += row.amount;
    } else {
      expense += row.amount;
    }
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;

  return c.json({
    month,
    summary: {
      income: round2(income),
      expense: round2(expense),
      balance: round2(income - expense),
      count: results.length,
    },
    transactions: results,
  });
});

transactionsRoute.get("/analytics", async (c) => {
  const userId = c.get("userId");
  const monthParam = c.req.query("month") || getCurrentBangkokMonth();
  const monthRange = getBangkokMonthRangeUtc(monthParam);
  if (!monthRange) {
    return c.json({ error: "รูปแบบเดือนไม่ถูกต้อง (ต้องเป็น YYYY-MM)" }, 400);
  }

  const yearParam = c.req.query("year") || monthParam.slice(0, 4);
  const yearRange = getBangkokYearRangeUtc(yearParam);
  if (!yearRange) {
    return c.json({ error: "รูปแบบปีไม่ถูกต้อง (ต้องเป็น YYYY)" }, 400);
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const { results: yearRows } = await c.env.DB.prepare(
    `SELECT amount, type, transaction_date
     FROM transactions
     WHERE user_id = ? AND transaction_date >= ? AND transaction_date < ?`
  )
    .bind(userId, yearRange.startUtc, yearRange.endUtc)
    .all<{ amount: number; type: "income" | "expense"; transaction_date: string }>();

  const monthlyBuckets = Array.from({ length: 12 }, (_, idx) => ({
    month: `${yearRange.year}-${String(idx + 1).padStart(2, "0")}`,
    monthIndex: idx + 1,
    label: THAI_SHORT_MONTHS[idx],
    income: 0,
    expense: 0,
    balance: 0,
    count: 0,
  }));

  let yearIncome = 0;
  let yearExpense = 0;
  for (const row of yearRows) {
    const parts = toBangkokDateParts(row.transaction_date);
    if (!parts || parts.year !== yearRange.year) continue;
    const bucket = monthlyBuckets[parts.month - 1];
    if (!bucket) continue;
    if (row.type === "income") {
      bucket.income += row.amount;
      yearIncome += row.amount;
    } else {
      bucket.expense += row.amount;
      yearExpense += row.amount;
    }
    bucket.count += 1;
  }

  for (const bucket of monthlyBuckets) {
    bucket.income = round2(bucket.income);
    bucket.expense = round2(bucket.expense);
    bucket.balance = round2(bucket.income - bucket.expense);
  }

  const [mYearStr, mMonthStr] = monthParam.split("-");
  const mYear = Number.parseInt(mYearStr, 10);
  const mMonth = Number.parseInt(mMonthStr, 10);
  const daysInMonth = new Date(Date.UTC(mYear, mMonth, 0)).getUTCDate();

  let monthRows = yearRows;
  if (mYear !== yearRange.year) {
    const res = await c.env.DB.prepare(
      `SELECT amount, type, transaction_date
       FROM transactions
       WHERE user_id = ? AND transaction_date >= ? AND transaction_date < ?`
    )
      .bind(userId, monthRange.startUtc, monthRange.endUtc)
      .all<{ amount: number; type: "income" | "expense"; transaction_date: string }>();
    monthRows = res.results;
  }

  const dailyBuckets = Array.from({ length: daysInMonth }, (_, idx) => {
    const day = idx + 1;
    return {
      day,
      date: `${mYear}-${String(mMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      income: 0,
      expense: 0,
      count: 0,
    };
  });

  let monthIncome = 0;
  let monthExpense = 0;
  let monthCount = 0;
  for (const row of monthRows) {
    const parts = toBangkokDateParts(row.transaction_date);
    if (!parts || parts.year !== mYear || parts.month !== mMonth) continue;
    const bucket = dailyBuckets[parts.day - 1];
    if (!bucket) continue;
    if (row.type === "income") {
      bucket.income += row.amount;
      monthIncome += row.amount;
    } else {
      bucket.expense += row.amount;
      monthExpense += row.amount;
    }
    bucket.count += 1;
    monthCount += 1;
  }

  for (const bucket of dailyBuckets) {
    bucket.income = round2(bucket.income);
    bucket.expense = round2(bucket.expense);
  }

  return c.json({
    year: yearRange.year,
    month: monthParam,
    yearSummary: {
      income: round2(yearIncome),
      expense: round2(yearExpense),
      balance: round2(yearIncome - yearExpense),
      count: yearRows.length,
    },
    monthSummary: {
      income: round2(monthIncome),
      expense: round2(monthExpense),
      balance: round2(monthIncome - monthExpense),
      count: monthCount,
    },
    monthly: monthlyBuckets,
    daily: dailyBuckets,
  });
});

transactionsRoute.post("/", async (c) => {
  const userId = c.get("userId");
  let body: Record<string, unknown>;
  try {
    body = await c.req.json<Record<string, unknown>>();
  } catch {
    return c.json({ error: "ข้อมูล JSON ไม่ถูกต้อง" }, 400);
  }

  const amount = parseAmount(body.amount);
  if (amount === null) {
    return c.json({ error: "กรุณาระบุยอดเงินที่มากกว่า 0" }, 400);
  }

  const type = body.type === undefined ? "expense" : parseType(body.type);
  if (!type) {
    return c.json({ error: "ประเภทรายการต้องเป็น income หรือ expense" }, 400);
  }

  const category = body.category === undefined ? "ทั่วไป" : parseCategory(body.category);
  if (!category) {
    return c.json({ error: "กรุณาระบุหมวดหมู่ให้ถูกต้อง (ไม่เกิน 50 ตัวอักษร)" }, 400);
  }

  const categoryConfirmed = parseConfirmed(body.category_confirmed);
  if (categoryConfirmed === null) {
    return c.json({ error: "category_confirmed ต้องเป็น true หรือ false" }, 400);
  }

  const note = parseNote(body.note) ?? null;

  const transactionDate =
    body.transaction_date === undefined
      ? new Date().toISOString()
      : parseIsoDate(body.transaction_date);
  if (!transactionDate) {
    return c.json({ error: "รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น ISO 8601)" }, 400);
  }

  const slipHash = parseSlipHash(body.slip_hash);
  if (slipHash === "invalid") {
    return c.json({ error: "รูปแบบ slip_hash ไม่ถูกต้อง" }, 400);
  }
  const source = parseSource(body.source, slipHash);

  if (slipHash) {
    const existing = await c.env.DB.prepare(
      `SELECT id, amount, transaction_date FROM transactions WHERE user_id = ? AND slip_hash = ? LIMIT 1`
    )
      .bind(userId, slipHash)
      .first<{ id: string; amount: number; transaction_date: string }>();

    if (existing) {
      return c.json(
        {
          error: "สลิปนี้ถูกบันทึกไปแล้วในระบบ",
          code: "DUPLICATE_SLIP",
          existingId: existing.id,
        },
        409
      );
    }

    // Cross-source semantic dedup ONLY (notification <-> slip within +/- 3 minutes) scoped per user
    if (source === "notification" || source === "slip") {
      const otherSource = source === "notification" ? "slip" : "notification";
      const txMs = new Date(transactionDate).getTime();
      const windowStart = new Date(txMs - SEMANTIC_DEDUP_WINDOW_MS).toISOString();
      const windowEnd = new Date(txMs + SEMANTIC_DEDUP_WINDOW_MS).toISOString();
      const { results: nearby } = await c.env.DB.prepare(
        `SELECT id, note, category, category_confirmed, transaction_date, source
         FROM transactions
         WHERE user_id = ?
           AND slip_hash IS NOT NULL
           AND source = ?
           AND type = ?
           AND amount = ?
           AND transaction_date >= ?
           AND transaction_date <= ?
         ORDER BY transaction_date DESC
         LIMIT 10`
      )
        .bind(userId, otherSource, type, amount, windowStart, windowEnd)
        .all<{
          id: string;
          note: string | null;
          category: string;
          category_confirmed: number;
          transaction_date: string;
          source: string | null;
        }>();

      const matched = nearby.find((row) => isLikelyDuplicateSlipNote(row.note, note));
      if (matched) {
        const shouldEnrichNote =
          !extractCounterpartyKey(matched.note) && Boolean(extractCounterpartyKey(note));
        const shouldEnrichCategory =
          matched.category === "ทั่วไป" &&
          matched.category_confirmed === 0 &&
          category !== "ทั่วไป";

        if (shouldEnrichNote || shouldEnrichCategory) {
          await c.env.DB.prepare(
            `UPDATE transactions SET note = ?, category = ? WHERE id = ? AND user_id = ?`
          )
            .bind(
              shouldEnrichNote ? note : matched.note,
              shouldEnrichCategory ? category : matched.category,
              matched.id,
              userId
            )
            .run();
        }

        return c.json(
          {
            error: "สลิปนี้ถูกบันทึกไปแล้วในระบบ",
            code: "DUPLICATE_SLIP",
            existingId: matched.id,
          },
          409
        );
      }
    }

    const counterparty = extractCounterpartyKey(note);
    if (source === "slip" && counterparty) {
      const txMs = new Date(transactionDate).getTime();
      const { results: earlier } = await c.env.DB.prepare(
        `SELECT id, note
         FROM transactions
         WHERE user_id = ?
           AND slip_hash IS NOT NULL AND COALESCE(source, 'slip') = 'slip'
           AND type = ?
           AND amount = ?
           AND transaction_date >= ?
           AND transaction_date <= ?
           AND datetime(created_at) <= datetime(?)
         LIMIT 10`
      )
        .bind(
          userId,
          type,
          amount,
          new Date(txMs - SEMANTIC_DEDUP_WINDOW_MS).toISOString(),
          new Date(txMs + SEMANTIC_DEDUP_WINDOW_MS).toISOString(),
          new Date(Date.now() - SLIP_REIMPORT_AGE_MS).toISOString()
        )
        .all<{ id: string; note: string | null }>();

      const reimported = earlier.find((row) => extractCounterpartyKey(row.note) === counterparty);
      if (reimported) {
        return c.json(
          {
            error: "สลิปนี้ถูกบันทึกไปแล้วในระบบ",
            code: "DUPLICATE_SLIP",
            existingId: reimported.id,
          },
          409
        );
      }
    }
  }

  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      `INSERT INTO transactions (id, user_id, amount, type, category, note, slip_hash, source, transaction_date, category_confirmed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        userId,
        amount,
        type,
        category,
        note,
        slipHash,
        source,
        transactionDate,
        categoryConfirmed ?? 0
      )
      .run();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE") && message.includes("slip_hash")) {
      return c.json(
        {
          error: "สลิปนี้ถูกบันทึกไปแล้วในระบบ",
          code: "DUPLICATE_SLIP",
        },
        409
      );
    }
    throw err;
  }

  const created = await c.env.DB.prepare(
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at, category_confirmed
     FROM transactions WHERE id = ? AND user_id = ? LIMIT 1`
  )
    .bind(id, userId)
    .first<TransactionRow>();

  console.log(
    JSON.stringify({
      event: "transaction_created",
      id,
      type,
      category,
      hasSlipHash: Boolean(slipHash),
    })
  );

  return c.json({ transaction: created }, 201);
});

transactionsRoute.put("/:id", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  if (!id || id.length > 64) {
    return c.json({ error: "รหัสรายการไม่ถูกต้อง" }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at, category_confirmed
     FROM transactions WHERE id = ? AND user_id = ? LIMIT 1`
  )
    .bind(id, userId)
    .first<TransactionRow>();

  if (!existing) {
    return c.json({ error: "ไม่พบรายการที่ต้องการแก้ไข" }, 404);
  }

  let body: Record<string, unknown>;
  try {
    body = await c.req.json<Record<string, unknown>>();
  } catch {
    return c.json({ error: "ข้อมูล JSON ไม่ถูกต้อง" }, 400);
  }

  const nextAmount = body.amount === undefined ? existing.amount : parseAmount(body.amount);
  if (nextAmount === null) {
    return c.json({ error: "กรุณาระบุยอดเงินที่มากกว่า 0" }, 400);
  }

  const nextType = body.type === undefined ? existing.type : parseType(body.type);
  if (!nextType) {
    return c.json({ error: "ประเภทรายการต้องเป็น income หรือ expense" }, 400);
  }

  const nextCategory = body.category === undefined ? existing.category : parseCategory(body.category);
  if (!nextCategory) {
    return c.json({ error: "กรุณาระบุหมวดหมู่ให้ถูกต้อง" }, 400);
  }

  const parsedConfirmed = parseConfirmed(body.category_confirmed);
  if (parsedConfirmed === null) {
    return c.json({ error: "category_confirmed ต้องเป็น true หรือ false" }, 400);
  }
  const nextConfirmed = parsedConfirmed ?? existing.category_confirmed;

  const parsedNote = parseNote(body.note);
  const nextNote = parsedNote === undefined ? existing.note : parsedNote;

  const nextDate =
    body.transaction_date === undefined
      ? existing.transaction_date
      : parseIsoDate(body.transaction_date);
  if (!nextDate) {
    return c.json({ error: "รูปแบบวันที่ไม่ถูกต้อง" }, 400);
  }

  await c.env.DB.prepare(
    `UPDATE transactions
     SET amount = ?, type = ?, category = ?, note = ?, transaction_date = ?, category_confirmed = ?
     WHERE id = ? AND user_id = ?`
  )
    .bind(nextAmount, nextType, nextCategory, nextNote, nextDate, nextConfirmed, id, userId)
    .run();

  const updated = await c.env.DB.prepare(
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at, category_confirmed
     FROM transactions WHERE id = ? AND user_id = ? LIMIT 1`
  )
    .bind(id, userId)
    .first<TransactionRow>();

  console.log(JSON.stringify({ event: "transaction_updated", id }));

  return c.json({ transaction: updated });
});

transactionsRoute.delete("/", async (c) => {
  const userId = c.get("userId");
  if (c.req.query("confirm") !== "all") {
    return c.json({ error: "กรุณายืนยันการลบข้อมูลทั้งหมด (?confirm=all)" }, 400);
  }

  const result = await c.env.DB.prepare(`DELETE FROM transactions WHERE user_id = ?`)
    .bind(userId)
    .run();
  const count = result.meta.changes ?? 0;

  console.log(JSON.stringify({ event: "transactions_deleted_all", count }));

  return c.json({ deleted: true, count });
});

transactionsRoute.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  if (!id || id.length > 64) {
    return c.json({ error: "รหัสรายการไม่ถูกต้อง" }, 400);
  }

  const result = await c.env.DB.prepare(`DELETE FROM transactions WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .run();

  if (!result.meta.changes) {
    return c.json({ error: "ไม่พบรายการที่ต้องการลบ" }, 404);
  }

  console.log(JSON.stringify({ event: "transaction_deleted", id }));

  return c.json({ deleted: true, id });
});
