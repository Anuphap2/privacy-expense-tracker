import { describe, expect, it } from "vitest";
import { buildTransactionsCsv } from "./csvExport";
import { formatAxisTick } from "../components/SpendingCharts";
import type { Transaction } from "../types";

describe("CSV export & chart axis formatting", () => {
  it("generates UTF-8 BOM CSV with escaped Thai notes and Bangkok timestamps", () => {
    const sample: Transaction[] = [
      {
        id: "tx-1",
        amount: 1250.5,
        type: "expense",
        category: "อาหาร",
        note: 'โอนให้ ร้าน "ก๋วยเตี๋ยว, ป้าณี"',
        slip_hash: null,
        transaction_date: "2026-12-30T05:30:00.000Z", // 12:30+07
        created_at: "2026-12-30T05:30:00.000Z",
        category_confirmed: 1,
      },
      {
        id: "tx-2",
        amount: 35000,
        type: "income",
        category: "เงินเดือน",
        note: "เงินเดือนบริษัท",
        slip_hash: null,
        transaction_date: "2026-12-29T02:00:00.000Z", // 09:00+07
        created_at: "2026-12-29T02:00:00.000Z",
        category_confirmed: 1,
      },
    ];

    const csv = buildTransactionsCsv(sample);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("วันที่,เวลา,ประเภท,หมวดหมู่,รายการ,จำนวนเงิน (บาท)");
    expect(lines[1]).toBe('2026-12-30,12:30,รายจ่าย,อาหาร,"ร้าน ""ก๋วยเตี๋ยว, ป้าณี""",-1250.50');
    expect(lines[2]).toBe("2026-12-29,09:00,รายรับ,เงินเดือน,เงินเดือนบริษัท,35000.00");
  });

  it("neutralizes spreadsheet formula prefixes in exported text cells without altering negative amounts", () => {
    const sample: Transaction[] = [
      {
        id: "tx-formula",
        amount: 99,
        type: "expense",
        category: "+อาหาร",
        note: "=HYPERLINK(\"http://evil.example\")",
        slip_hash: null,
        transaction_date: "2026-12-30T05:30:00.000Z",
        created_at: "2026-12-30T05:30:00.000Z",
        category_confirmed: 1,
      },
    ];
    const csv = buildTransactionsCsv(sample);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines[1]).toBe('2026-12-30,12:30,รายจ่าย,\'+อาหาร,"\'=HYPERLINK(""http://evil.example"")",-99.00');
  });

  it("never renders 0K on chart Y-axis ticks", () => {
    expect(formatAxisTick(0, 50_000)).toBe("0");
    expect(formatAxisTick(0, 2_000_000)).toBe("0");
    expect(formatAxisTick(2000, 4000)).toBe("2,000");
    expect(formatAxisTick(20000, 40000)).toBe("20K");
    expect(formatAxisTick(1500000, 2000000)).toBe("1.5M");
  });
});
