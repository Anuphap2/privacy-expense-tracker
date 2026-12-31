import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppBindings } from "./auth";
import {
  extractCounterpartyKey,
  isLikelyDuplicateSlipNote,
  transactionsRoute,
} from "./transactions";

interface StoredRow {
  id: string;
  user_id: string;
  amount: number;
  type: "income" | "expense";
  category: string;
  note: string | null;
  slip_hash: string | null;
  source: string | null;
  transaction_date: string;
  created_at: string;
  category_confirmed: number;
  is_transfer?: number;
}

function createFakeD1(initialRows: Array<Omit<StoredRow, "user_id"> & { user_id?: string }> = []): D1Database {
  const rows: StoredRow[] = initialRows.map((r) => ({
    ...r,
    user_id: r.user_id ?? "owner",
    is_transfer: r.is_transfer ?? 0,
  }));

  const db = {
    prepare(sql: string) {
      let bindings: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          bindings = args;
          return stmt;
        },
        async first<T>() {
          if (sql.includes("FROM category_rules")) {
            return null;
          }
          if (sql.includes("WHERE user_id = ? AND slip_hash = ?")) {
            const [userId, hash] = bindings as [string, string];
            return (rows.find((r) => r.user_id === userId && r.slip_hash === hash) as T | undefined) ?? null;
          }
          if (sql.includes("WHERE id = ? AND user_id = ?")) {
            const [id, userId] = bindings as [string, string];
            return (rows.find((r) => r.id === id && r.user_id === userId) as T | undefined) ?? null;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes("COALESCE(source, 'slip') = 'slip'")) {
            const [userId, type, amount, start, end, createdBefore] = bindings as [
              string,
              string,
              number,
              string,
              string,
              string,
            ];
            const results = rows.filter(
              (r) =>
                r.user_id === userId &&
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
          if (sql.includes("AND slip_hash IS NOT NULL")) {
            const [userId, otherSource, type, amount, start, end] = bindings as [
              string,
              string,
              string,
              number,
              string,
              string,
            ];
            const results = rows.filter(
              (r) =>
                r.user_id === userId &&
                r.slip_hash !== null &&
                r.source === otherSource &&
                r.type === type &&
                r.amount === amount &&
                r.transaction_date >= start &&
                r.transaction_date <= end
            );
            return { results: results as T[] };
          }
          if (sql.includes("strftime('%Y-%m', datetime(transaction_date, '+7 hours'))")) {
            const [userId, start, end] = bindings as [string, string, string];
            const map = new Map<string, { bucket: string; income: number; expense: number; count: number }>();
            for (const r of rows) {
              if (r.is_transfer || r.user_id !== userId || r.transaction_date < start || r.transaction_date >= end) {
                continue;
              }
              const bkk = new Date(new Date(r.transaction_date).getTime() + 7 * 60 * 60 * 1000);
              const bucket = `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, "0")}`;
              const entry = map.get(bucket) ?? { bucket, income: 0, expense: 0, count: 0 };
              if (r.type === "income") entry.income += r.amount;
              else entry.expense += r.amount;
              entry.count += 1;
              map.set(bucket, entry);
            }
            return { results: Array.from(map.values()) as T[] };
          }
          if (sql.includes("strftime('%Y-%m-%d', datetime(transaction_date, '+7 hours'))")) {
            const [userId, start, end] = bindings as [string, string, string];
            const map = new Map<string, { bucket: string; income: number; expense: number; count: number }>();
            for (const r of rows) {
              if (r.is_transfer || r.user_id !== userId || r.transaction_date < start || r.transaction_date >= end) {
                continue;
              }
              const bkk = new Date(new Date(r.transaction_date).getTime() + 7 * 60 * 60 * 1000);
              const bucket = `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, "0")}-${String(bkk.getUTCDate()).padStart(2, "0")}`;
              const entry = map.get(bucket) ?? { bucket, income: 0, expense: 0, count: 0 };
              if (r.type === "income") entry.income += r.amount;
              else entry.expense += r.amount;
              entry.count += 1;
              map.set(bucket, entry);
            }
            return { results: Array.from(map.values()) as T[] };
          }
          if (sql.includes("WHERE user_id = ? AND transaction_date >= ? AND transaction_date < ?")) {
            const [userId, start, end] = bindings as [string, string, string];
            const results = rows.filter(
              (r) => r.user_id === userId && r.transaction_date >= start && r.transaction_date < end
            );
            return { results: results as T[] };
          }
          return { results: rows as T[] };
        },
        async run() {
          if (sql.includes("INTO category_rules")) {
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("INSERT INTO transactions")) {
            const [
              id,
              user_id,
              amount,
              type,
              category,
              note,
              slip_hash,
              source,
              transaction_date,
              category_confirmed,
              is_transfer,
            ] = bindings as [
              string,
              string,
              number,
              "income" | "expense",
              string,
              string | null,
              string | null,
              string | null,
              string,
              number,
              number | undefined,
            ];
            if (slip_hash && rows.some((r) => r.user_id === user_id && r.slip_hash === slip_hash)) {
              throw new Error("UNIQUE constraint failed: transactions.user_id, transactions.slip_hash");
            }
            rows.push({
              id,
              user_id,
              amount,
              type,
              category,
              note,
              slip_hash,
              source,
              transaction_date,
              created_at: new Date().toISOString(),
              category_confirmed,
              is_transfer: is_transfer ?? 0,
            });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE transactions SET note = ?, category = ? WHERE id = ? AND user_id = ?")) {
            const [note, category, id, userId] = bindings as [string | null, string, string, string];
            const row = rows.find((r) => r.id === id && r.user_id === userId);
            if (row) {
              row.note = note;
              row.category = category;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.startsWith("UPDATE transactions")) {
            const [amount, type, category, note, date, confirmed, isTransfer, id, userId] = bindings as [
              number,
              "income" | "expense",
              string,
              string | null,
              string,
              number,
              number,
              string,
              string,
            ];
            const row = rows.find((r) => r.id === id && r.user_id === userId);
            if (row) {
              row.amount = amount;
              row.type = type;
              row.category = category;
              row.note = note;
              row.transaction_date = date;
              row.category_confirmed = confirmed;
              row.is_transfer = isTransfer;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql === "DELETE FROM transactions WHERE user_id = ?") {
            const [userId] = bindings as [string];
            const before = rows.length;
            for (let i = rows.length - 1; i >= 0; i -= 1) {
              if (rows[i].user_id === userId) rows.splice(i, 1);
            }
            return { meta: { changes: before - rows.length } };
          }
          if (sql === "DELETE FROM transactions WHERE id = ? AND user_id = ?") {
            const [id, userId] = bindings as [string, string];
            const idx = rows.findIndex((r) => r.id === id && r.user_id === userId);
            if (idx >= 0) {
              rows.splice(idx, 1);
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };

  return db as unknown as D1Database;
}

function createMountedApp() {
  const app = new Hono<AppBindings>();
  app.use("*", async (c, next) => {
    const uid = c.req.header("x-test-user") ?? "owner";
    c.set("userId", uid);
    await next();
  });
  app.route("/", transactionsRoute);
  return app;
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
    const app = createMountedApp();

    const notifRes = await app.request(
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

    const slipRes = await app.request(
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

    const listRes = await app.request("/?month=2026-12", { method: "GET" }, env);
    const listBody = (await listRes.json()) as { transactions: StoredRow[] };
    expect(listBody.transactions).toHaveLength(1);
    expect(listBody.transactions[0].note).toBe("โอนให้ Cafe Amazon");
    expect(listBody.transactions[0].category).toBe("อาหาร");
  });

  it("allows rapid consecutive notifications of the exact same amount from the same account", async () => {
    const db = createFakeD1();
    const env = { DB: db } as Env;
    const app = createMountedApp();

    const firstNotif = await app.request(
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

    const secondNotif = await app.request(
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

    const listRes = await app.request("/?month=2026-12", { method: "GET" }, env);
    const listBody = (await listRes.json()) as { transactions: StoredRow[] };
    expect(listBody.transactions).toHaveLength(2);
  });

  it("skips an old slip that is imported again with a different hash, but keeps rapid repeat transfers", async () => {
    const app = createMountedApp();
    const savedSlip = (createdAt: string): StoredRow => ({
      id: "old-slip",
      user_id: "owner",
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
      app.request(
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
    const app = createMountedApp();

    const firstSlip = await app.request(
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

    const manualEntry = await app.request(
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

describe("multi-user data isolation", () => {
  it("isolates reads, updates, deletes, delete-all, and slip_hash uniqueness across users", async () => {
    const db = createFakeD1();
    const env = { DB: db } as Env;
    const app = createMountedApp();
    const sharedHash = "9".repeat(64);

    // User A creates a transaction with a slip hash
    const createA = await app.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "user-a" },
        body: JSON.stringify({
          amount: 500,
          type: "expense",
          category: "อาหาร",
          note: "ข้าวของ A",
          slip_hash: sharedHash,
          transaction_date: "2026-12-30T10:00:00.000Z",
        }),
      },
      env
    );
    expect(createA.status).toBe(201);
    const txA = ((await createA.json()) as { transaction: StoredRow }).transaction;

    // User B sees 0 transactions initially
    const listB0 = await app.request(
      "/?month=2026-12",
      { method: "GET", headers: { "x-test-user": "user-b" } },
      env
    );
    expect(((await listB0.json()) as { transactions: StoredRow[] }).transactions).toHaveLength(0);

    // User B can upload the same slip hash without colliding with User A
    const createB = await app.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "user-b" },
        body: JSON.stringify({
          amount: 500,
          type: "expense",
          category: "อาหาร",
          note: "ข้าวของ B",
          slip_hash: sharedHash,
          transaction_date: "2026-12-30T10:00:00.000Z",
        }),
      },
      env
    );
    expect(createB.status).toBe(201);

    // User B cannot update or delete User A's transaction
    const editCross = await app.request(
      `/${txA.id}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-test-user": "user-b" },
        body: JSON.stringify({ amount: 999 }),
      },
      env
    );
    expect(editCross.status).toBe(404);

    const deleteCross = await app.request(
      `/${txA.id}`,
      { method: "DELETE", headers: { "x-test-user": "user-b" } },
      env
    );
    expect(deleteCross.status).toBe(404);

    // User B delete-all only deletes User B's rows, leaving User A untouched
    const deleteAllB = await app.request(
      "/?confirm=all",
      { method: "DELETE", headers: { "x-test-user": "user-b" } },
      env
    );
    expect(await deleteAllB.json()).toEqual({ deleted: true, count: 1 });

    const listA = await app.request(
      "/?month=2026-12",
      { method: "GET", headers: { "x-test-user": "user-a" } },
      env
    );
    expect(((await listA.json()) as { transactions: StoredRow[] }).transactions).toHaveLength(1);
  });
});

describe("DELETE /api/transactions (delete all)", () => {
  it("fails closed with 401 when userId is missing from context", async () => {
    const db = createFakeD1();
    const env = { DB: db } as Env;
    const res = await transactionsRoute.request("/?month=2026-12", { method: "GET" }, env);
    expect(res.status).toBe(401);
  });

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
    const app = createMountedApp();

    const missingConfirm = await app.request("/", { method: "DELETE" }, env);
    expect(missingConfirm.status).toBe(400);

    const confirmed = await app.request(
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
        transaction_date: "2026-01-15T05:00:00.000Z",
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
        transaction_date: "2026-12-30T05:00:00.000Z",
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
        transaction_date: "2026-12-30T10:00:00.000Z",
        created_at: "2026-12-30T10:00:00.000Z",
        category_confirmed: 1,
      },
    ]);
    const env = { DB: db } as Env;
    const app = createMountedApp();

    const res = await app.request(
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

  it("executes SQL GROUP BY accurately against real SQLite across UTC midnight", async () => {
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
       VALUES (?, ?, ?, ?, 'อาหาร', ?, ?)`
    );
    // 2026-12-30T17:30:00.000Z === 2026-12-31 00:30+07 (Bangkok day 31)
    insert.run("t1", "owner", 120.5, "expense", "2026-12-30T17:30:00.000Z", 0);
    insert.run("t2", "owner", 500, "income", "2026-01-01T00:00:00.000Z", 0);
    insert.run("t3", "other", 9999, "expense", "2026-12-30T17:30:00.000Z", 0);
    insert.run("t4", "owner", 7500, "expense", "2026-12-30T17:30:00.000Z", 1);

    const db = {
      prepare(sql: string) {
        let bindings: (string | number | null)[] = [];
        const stmt = {
          bind(...args: (string | number | null)[]) {
            bindings = args;
            return stmt;
          },
          async all<T>() {
            return { results: sqlite.prepare(sql).all(...bindings) as T[] };
          },
        };
        return stmt;
      },
    } as unknown as D1Database;

    const app = createMountedApp();
    const res = await app.request("/analytics?year=2026&month=2026-12", { method: "GET" }, { DB: db } as Env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      yearSummary: { income: number; expense: number; count: number };
      daily: Array<{ day: number; expense: number }>;
    };
    expect(body.yearSummary).toMatchObject({ income: 500, expense: 120.5, count: 2 });
    expect(body.daily[29]).toMatchObject({ day: 30, expense: 0 });
    expect(body.daily[30]).toMatchObject({ day: 31, expense: 120.5 });
  });
});

function createRealSqliteD1(): D1Database {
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
  return {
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
  } as unknown as D1Database;
}

describe("server-side category rules, self-transfers, and global search", () => {
  it("learns recipient rules on confirmed edit and auto-applies to future auto-captured slips", async () => {
    const db = createRealSqliteD1();
    const env = { DB: db } as Env;
    const app = createMountedApp();

    // 1. First slip arrives unconfirmed -> defaults to ทั่วไป
    const first = await app.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 65,
          type: "expense",
          category: "ทั่วไป",
          note: "โอนให้ ร้านกาแฟอเมซอน",
          transaction_date: "2026-11-10T03:00:00.000Z",
          category_confirmed: false,
        }),
      },
      env
    );
    expect(first.status).toBe(201);
    const firstTx = ((await first.json()) as { transaction: StoredRow }).transaction;
    expect(firstTx.category).toBe("ทั่วไป");
    expect(firstTx.category_confirmed).toBe(0);

    // 2. User categorizes it as อาหาร -> server learns rule
    const edit = await app.request(
      `/${firstTx.id}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "อาหาร", category_confirmed: true }),
      },
      env
    );
    expect(edit.status).toBe(200);

    // 3. Second slip from Android background arrives unconfirmed -> auto-categorized to อาหาร!
    const second = await app.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 70,
          type: "expense",
          category: "ทั่วไป",
          note: "โอนให้ กาแฟอเมซอน",
          transaction_date: "2026-12-15T03:00:00.000Z",
          category_confirmed: false,
        }),
      },
      env
    );
    expect(second.status).toBe(201);
    const secondTx = ((await second.json()) as { transaction: StoredRow }).transaction;
    expect(secondTx.category).toBe("อาหาร");
    expect(secondTx.category_confirmed).toBe(1);

    // 4. Mark a self-transfer -> excluded from expense summary AND auto-applied next time
    const selfTx = await app.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 5000,
          type: "expense",
          category: "โอนเอง",
          note: "โอนให้ นายอนุภาพ บัญชีออม",
          is_transfer: true,
          transaction_date: "2026-12-16T03:00:00.000Z",
          category_confirmed: true,
        }),
      },
      env
    );
    expect(selfTx.status).toBe(201);

    const autoSelf = await app.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: 3000,
          type: "expense",
          category: "ทั่วไป",
          note: "โอนให้ อนุภาพ บัญชีออม",
          transaction_date: "2026-12-17T03:00:00.000Z",
          category_confirmed: false,
        }),
      },
      env
    );
    expect(autoSelf.status).toBe(201);
    const autoSelfTx = ((await autoSelf.json()) as { transaction: StoredRow }).transaction;
    expect(autoSelfTx.is_transfer).toBe(1);
    expect(autoSelfTx.category).toBe("โอนเอง");

    // Monthly summary excludes self-transfers (only 70 in Dec, not 8070)
    const decRes = await app.request("/?month=2026-12", { method: "GET" }, env);
    const decBody = (await decRes.json()) as { summary: { expense: number; count: number } };
    expect(decBody.summary.expense).toBe(70);
    expect(decBody.summary.count).toBe(3);

    // Global search finds across Nov + Dec and isolates users
    const searchRes = await app.request("/search?q=%E0%B8%81%E0%B8%B2%E0%B9%81%E0%B8%9F", { method: "GET" }, env);
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as {
      summary: { expense: number; count: number };
      transactions: StoredRow[];
    };
    expect(searchBody.transactions).toHaveLength(2);
    expect(searchBody.summary.expense).toBe(135);
    expect(searchBody.summary.count).toBe(2);

    const otherUserSearch = await app.request(
      "/search?q=%E0%B8%81%E0%B8%B2%E0%B9%81%E0%B8%9F",
      { method: "GET", headers: { "x-test-user": "someone-else" } },
      env
    );
    expect(((await otherUserSearch.json()) as { transactions: StoredRow[] }).transactions).toHaveLength(0);
  });
});
