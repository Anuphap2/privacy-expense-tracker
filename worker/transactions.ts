import { Hono } from "hono";

export interface AppBindings {
  Bindings: Env;
}

interface TransactionRow {
  id: string;
  amount: number;
  type: "income" | "expense";
  category: string;
  note: string | null;
  slip_hash: string | null;
  transaction_date: string;
  created_at: string;
}

const MONTH_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

function getCurrentBangkokMonth(): string {
  const now = new Date();
  const bangkok = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = bangkok.getUTCFullYear();
  const month = String(bangkok.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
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

export const transactionsRoute = new Hono<AppBindings>();

transactionsRoute.get("/", async (c) => {
  const month = c.req.query("month") || getCurrentBangkokMonth();
  const range = getBangkokMonthRangeUtc(month);
  if (!range) {
    return c.json({ error: "รูปแบบเดือนไม่ถูกต้อง (ต้องเป็น YYYY-MM)" }, 400);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at
     FROM transactions
     WHERE transaction_date >= ? AND transaction_date < ?
     ORDER BY transaction_date DESC, created_at DESC`
  )
    .bind(range.startUtc, range.endUtc)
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

transactionsRoute.post("/", async (c) => {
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

  if (slipHash) {
    const existing = await c.env.DB.prepare(
      `SELECT id, amount, transaction_date FROM transactions WHERE slip_hash = ? LIMIT 1`
    )
      .bind(slipHash)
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
  }

  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      `INSERT INTO transactions (id, amount, type, category, note, slip_hash, transaction_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, amount, type, category, note, slipHash, transactionDate)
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
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at
     FROM transactions WHERE id = ? LIMIT 1`
  )
    .bind(id)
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
  const id = c.req.param("id");
  if (!id || id.length > 64) {
    return c.json({ error: "รหัสรายการไม่ถูกต้อง" }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at
     FROM transactions WHERE id = ? LIMIT 1`
  )
    .bind(id)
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
     SET amount = ?, type = ?, category = ?, note = ?, transaction_date = ?
     WHERE id = ?`
  )
    .bind(nextAmount, nextType, nextCategory, nextNote, nextDate, id)
    .run();

  const updated = await c.env.DB.prepare(
    `SELECT id, amount, type, category, note, slip_hash, transaction_date, created_at
     FROM transactions WHERE id = ? LIMIT 1`
  )
    .bind(id)
    .first<TransactionRow>();

  console.log(JSON.stringify({ event: "transaction_updated", id }));

  return c.json({ transaction: updated });
});

transactionsRoute.delete("/:id", async (c) => {
  const id = c.req.param("id");
  if (!id || id.length > 64) {
    return c.json({ error: "รหัสรายการไม่ถูกต้อง" }, 400);
  }

  const result = await c.env.DB.prepare(`DELETE FROM transactions WHERE id = ?`)
    .bind(id)
    .run();

  if (!result.meta.changes) {
    return c.json({ error: "ไม่พบรายการที่ต้องการลบ" }, 404);
  }

  console.log(JSON.stringify({ event: "transaction_deleted", id }));

  return c.json({ deleted: true, id });
});
