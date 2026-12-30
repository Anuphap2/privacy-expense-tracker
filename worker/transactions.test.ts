import { describe, expect, it } from "vitest";
import {
  extractCounterpartyKey,
  isLikelyDuplicateSlipNote,
  transactionsRoute,
} from "./transactions";

interface StoredRow {
  id: string;
  amount: number;
  type: "income" | "expense";
  category: string;
  note: string | null;
  slip_hash: string | null;
  source: string | null;
  transaction_date: string;
  created_at: string;
  category_confirmed: number;
}

function createFakeD1(initialRows: StoredRow[] = []): D1Database {
  const rows = [...initialRows];

  const db = {
    prepare(sql: string) {
      let bindings: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          bindings = args;
          return stmt;
        },
        async first<T>() {
          if (sql.includes("WHERE slip_hash = ?")) {
            const [hash] = bindings as [string];
            return (rows.find((r) => r.slip_hash === hash) as T | undefined) ?? null;
          }
          if (sql.includes("WHERE id = ?")) {
            const [id] = bindings as [string];
            return (rows.find((r) => r.id === id) as T | undefined) ?? null;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes("COALESCE(source, 'slip') = 'slip'")) {
            const [type, amount, start, end, createdBefore] = bindings as [
              string,
              number,
              string,
              string,
              string,
            ];
            const results = rows.filter(
              (r) =>
                r.slip_hash !== null &&
                (r.source ?? "slip") === "slip" &&
                r.type === type &&
                r.amount === amount &&
                r.transaction_date >= start &&
                r.transaction_date <= end &&
                r.created_at <= createdBefore
            );
            return { results: results as T[] };
          }
          if (sql.includes("WHERE slip_hash IS NOT NULL")) {
            const [otherSource, type, amount, start, end] = bindings as [
              string,
              string,
              number,
              string,
              string,
            ];
            const results = rows.filter(
              (r) =>
                r.slip_hash !== null &&
                r.source === otherSource &&
                r.type === type &&
                r.amount === amount &&
                r.transaction_date >= start &&
                r.transaction_date <= end
            );
            return { results: results as T[] };
          }
          if (sql.includes("WHERE transaction_date >= ? AND transaction_date < ?")) {
            const [start, end] = bindings as [string, string];
            const results = rows.filter(
              (r) => r.transaction_date >= start && r.transaction_date < end
            );
            return { results: results as T[] };
          }
          return { results: rows as T[] };
        },
        async run() {
          if (sql.startsWith("INSERT INTO transactions")) {
            const [
              id,
              amount,
              type,
              category,
              note,
              slip_hash,
              source,
              transaction_date,
              category_confirmed,
            ] = bindings as [
              string,
              number,
              "income" | "expense",
              string,
              string | null,
              string | null,
              string | null,
              string,
              number,
            ];
            if (slip_hash && rows.some((r) => r.slip_hash === slip_hash)) {
              throw new Error("UNIQUE constraint failed: transactions.slip_hash");
            }
            rows.push({
              id,
              amount,
              type,
              category,
              note,
              slip_hash,
              source,
              transaction_date,
              created_at: new Date().toISOString(),
              category_confirmed,
            });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE transactions SET note = ?, category = ? WHERE id = ?")) {
            const [note, category, id] = bindings as [string | null, string, string];
            const row = rows.find((r) => r.id === id);
            if (row) {
              row.note = note;
              row.category = category;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql === "DELETE FROM transactions") {
            const count = rows.length;
            rows.length = 0;
            return { meta: { changes: count } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };

  return db as unknown as D1Database;
}

describe("semantic slip deduplication", () => {
  it("normalizes counterparty keys and ignores generic bank/slip notes", () => {
    expect(extractCounterpartyKey("แจ้งเตือน K PLUS")).toBeNull();
    expect(extractCounterpartyKey("สลิป Krungthai NEXT")).toBeNull();
    expect(extractCounterpartyKey("เงินเข้า (SCB)")).toBeNull();
    expect(extractCounterpartyKey("โอนให้ นายสมชาย ใจดี")).toBe("สมชายใจดี");
    expect(extractCounterpartyKey("โอนให้ สมชาย ใจดี (ค่าข้าว)")).toBe("สมชายใจดี");
  });

  it("matches generic vs specific notes and same/substring recipients, but separates distinct recipients", () => {
    expect(isLikelyDuplicateSlipNote("แจ้งเตือน K PLUS", "โอนให้ นายสมชาย ใจดี")).toBe(true);
    expect(isLikelyDuplicateSlipNote("โอนให้ นายสมชาย ใจดี", "โอนให้ สมชาย")).toBe(true);
    expect(isLikelyDuplicateSlipNote("โอนให้ ร้านก๋วยเตี๋ยว", "โอนให้ เซเว่น")).toBe(false);
  });

  it("blocks cross-source notification + slip duplicate within 3 minutes and enriches generic note", async () => {
    const db = createFakeD1();
    const env = { DB: db } as Env;

    const notifRes = await transactionsRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 120,
          type: "expense",
          category: "ทั่วไป",
          note: "แจ้งเตือน K PLUS",
          slip_hash: "1".repeat(64),
          source: "notification",
          transaction_date: "2026-12-30T10:00:00.000Z",
        }),
      },
      env
    );
    expect(notifRes.status).toBe(201);
    const created = (await notifRes.json()) as { transaction: StoredRow };

    const slipRes = await transactionsRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 120,
          type: "expense",
          category: "อาหาร",
          note: "โอนให้ Cafe Amazon",
          slip_hash: "2".repeat(64),
          source: "slip",
          transaction_date: "2026-12-30T10:01:30.000Z",
        }),
      },
      env
    );
    expect(slipRes.status).toBe(409);
    const dupBody = (await slipRes.json()) as { code: string; existingId: string };
    expect(dupBody.code).toBe("DUPLICATE_SLIP");
    expect(dupBody.existingId).toBe(created.transaction.id);

    const listRes = await transactionsRoute.request("/?month=2026-12", { method: "GET" }, env);
    const listBody = (await listRes.json()) as { transactions: StoredRow[] };
    expect(listBody.transactions).toHaveLength(1);
    expect(listBody.transactions[0].note).toBe("โอนให้ Cafe Amazon");
    expect(listBody.transactions[0].category).toBe("อาหาร");
  });

  it("allows rapid consecutive notifications of the exact same amount from the same account", async () => {
    const db = createFakeD1();
    const env = { DB: db } as Env;

    const firstNotif = await transactionsRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 9.99,
          type: "income",
          category: "ทั่วไป",
          note: "เงินเข้า (Krungthai NEXT)",
          slip_hash: "a".repeat(64),
          source: "notification",
          transaction_date: "2026-12-30T10:00:00.000Z",
        }),
      },
      env
    );
    expect(firstNotif.status).toBe(201);

    const secondNotif = await transactionsRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 9.99,
          type: "income",
          category: "ทั่วไป",
          note: "เงินเข้า (Krungthai NEXT)",
          slip_hash: "b".repeat(64),
          source: "notification",
          transaction_date: "2026-12-30T10:00:15.000Z",
        }),
      },
      env
    );
    expect(secondNotif.status).toBe(201);

    const listRes = await transactionsRoute.request("/?month=2026-12", { method: "GET" }, env);
    const listBody = (await listRes.json()) as { transactions: StoredRow[] };
    expect(listBody.transactions).toHaveLength(2);
  });

  it("skips an old slip that is imported again with a different hash, but keeps rapid repeat transfers", async () => {
    const savedSlip = (createdAt: string): StoredRow => ({
      id: "old-slip",
      amount: 85,
      type: "expense",
      category: "อาหาร",
      note: "โอนให้ นาง สมศรี รักไทย",
      slip_hash: "e".repeat(64),
      source: null,
      transaction_date: "2026-12-02T11:05:00.000Z",
      created_at: createdAt,
      category_confirmed: 0,
    });
    const importSlip = (env: Env, note: string | null) =>
      transactionsRoute.request(
        "/",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: 85,
            type: "expense",
            category: "อาหาร",
            note,
            slip_hash: "f".repeat(64),
            source: "slip",
            transaction_date: "2026-12-02T11:05:30.000Z",
          }),
        },
        env
      );

    const old = { DB: createFakeD1([savedSlip("2026-12-02T11:06:00.000Z")]) } as Env;
    const again = await importSlip(old, "โอนให้ สมศรี รักไทย");
    expect(again.status).toBe(409);
    expect(((await again.json()) as { existingId: string }).existingId).toBe("old-slip");

    const otherPerson = { DB: createFakeD1([savedSlip("2026-12-02T11:06:00.000Z")]) } as Env;
    expect((await importSlip(otherPerson, "โอนให้ ร้านกาแฟ")).status).toBe(201);
    const unknownPerson = { DB: createFakeD1([savedSlip("2026-12-02T11:06:00.000Z")]) } as Env;
    expect((await importSlip(unknownPerson, "สลิป K-PLUS")).status).toBe(201);

    const justNow = { DB: createFakeD1([savedSlip(new Date().toISOString())]) } as Env;
    expect((await importSlip(justNow, "โอนให้ นาง สมศรี รักไทย")).status).toBe(201);
  });

  it("allows manual entries (no slip_hash) alongside slip entries", async () => {
    const db = createFakeD1();
    const env = { DB: db } as Env;

    const firstSlip = await transactionsRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 50,
          type: "expense",
          category: "อาหาร",
          note: "โอนให้ ร้านน้ำปั่น",
          slip_hash: "c".repeat(64),
          source: "slip",
          transaction_date: "2026-12-30T10:00:00.000Z",
        }),
      },
      env
    );
    expect(firstSlip.status).toBe(201);

    const manualEntry = await transactionsRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 50,
          type: "expense",
          category: "อาหาร",
          note: "โอนให้ ร้านน้ำปั่น",
          slip_hash: null,
          transaction_date: "2026-12-30T10:01:00.000Z",
        }),
      },
      env
    );
    expect(manualEntry.status).toBe(201);
  });
});

describe("DELETE /api/transactions (delete all)", () => {
  it("requires ?confirm=all and deletes all rows when confirmed", async () => {
    const db = createFakeD1([
      {
        id: "tx-1",
        amount: 100,
        type: "expense",
        category: "อาหาร",
        note: "Test 1",
        slip_hash: null,
        source: null,
        transaction_date: "2026-12-30T10:00:00.000Z",
        created_at: "2026-12-30T10:00:00.000Z",
        category_confirmed: 1,
      },
      {
        id: "tx-2",
        amount: 200,
        type: "income",
        category: "ทั่วไป",
        note: "Test 2",
        slip_hash: "d".repeat(64),
        source: "notification",
        transaction_date: "2026-12-30T10:05:00.000Z",
        created_at: "2026-12-30T10:05:00.000Z",
        category_confirmed: 0,
      },
    ]);
    const env = { DB: db } as Env;

    const missingConfirm = await transactionsRoute.request("/", { method: "DELETE" }, env);
    expect(missingConfirm.status).toBe(400);

    const confirmed = await transactionsRoute.request(
      "/?confirm=all",
      { method: "DELETE" },
      env
    );
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({ deleted: true, count: 2 });
  });
});

describe("GET /api/transactions/analytics", () => {
  it("aggregates monthly (12-month) and daily buckets in Bangkok time", async () => {
    const db = createFakeD1([
      {
        id: "tx-jan",
        amount: 5000,
        type: "income",
        category: "ทั่วไป",
        note: "เงินเดือน",
        slip_hash: null,
        source: null,
        transaction_date: "2026-01-15T05:00:00.000Z", // 2026-01-15 12:00+07
        created_at: "2026-01-15T05:00:00.000Z",
        category_confirmed: 1,
      },
      {
        id: "tx-dec-1",
        amount: 150,
        type: "expense",
        category: "อาหาร",
        note: "ข้าวเที่ยง",
        slip_hash: null,
        source: null,
        transaction_date: "2026-12-30T05:00:00.000Z", // 2026-12-30 12:00+07
        created_at: "2026-12-30T05:00:00.000Z",
        category_confirmed: 1,
      },
      {
        id: "tx-dec-2",
        amount: 80,
        type: "expense",
        category: "อาหาร",
        note: "กาแฟ",
        slip_hash: null,
        source: null,
        transaction_date: "2026-12-30T10:00:00.000Z", // 2026-12-30 17:00+07
        created_at: "2026-12-30T10:00:00.000Z",
        category_confirmed: 1,
      },
    ]);
    const env = { DB: db } as Env;

    const res = await transactionsRoute.request(
      "/analytics?year=2026&month=2026-12",
      { method: "GET" },
      env
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      year: number;
      month: string;
      yearSummary: { income: number; expense: number; balance: number; count: number };
      monthly: Array<{ month: string; income: number; expense: number }>;
      daily: Array<{ day: number; expense: number }>;
    };
    expect(body.year).toBe(2026);
    expect(body.yearSummary).toEqual({ income: 5000, expense: 230, balance: 4770, count: 3 });
    expect(body.monthly).toHaveLength(12);
    expect(body.monthly[0]).toMatchObject({ month: "2026-01", income: 5000, expense: 0 });
    expect(body.monthly[11]).toMatchObject({ month: "2026-12", income: 0, expense: 230 });
    expect(body.daily).toHaveLength(31);
    expect(body.daily[29]).toMatchObject({ day: 30, expense: 230 });
  });
});
