import { describe, expect, it } from "vitest";
import {
  buildAutoTransactionNote,
  computeSlipHash,
  detectBankName,
  extractAmount,
  extractRecipientName,
  extractTransactionDate,
  inferCategoryFromSlip,
  parseSlipText,
} from "./slipParser";

describe("Thai bank slip OCR parser", () => {
  it("parses K-PLUS slip with 2-digit Buddhist year and ignores 0.00 fee", async () => {
    const sample = `
      โอนเงินสำเร็จ
      K+ กสิกรไทย
      30 ธ.ค. 69 14:30 น.
      จำนวน: 1,250.50 บาท
      ค่าธรรมเนียม: 0.00 บาท
      บันทึกช่วยจำ: ข้าวมันไก่กลางวัน
    `;

    const parsed = await parseSlipText(sample);
    expect(parsed.amount).toBe(1250.5);
    expect(parsed.dateDetected).toBe(true);
    expect(parsed.transactionDate).toBe("2026-12-30T07:30:00.000Z");
    expect(parsed.bankName).toBe("K-PLUS");
    expect(parsed.suggestedNote).toBe("ข้าวมันไก่กลางวัน");
    expect(parsed.slipHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("parses SCB slip with 4-digit Buddhist year and THB label", () => {
    const sample = `
      SCB ไทยพาณิชย์
      โอนเงินสำเร็จ
      15 ม.ค. 2569 - 09:45
      จำนวนเงิน
      340.00 THB
      ค่าธรรมเนียม 0.00 บาท
    `;

    expect(extractAmount(sample)).toBe(340);
    const { transactionDate, dateDetected } = extractTransactionDate(sample);
    expect(dateDetected).toBe(true);
    expect(transactionDate).toBe("2026-01-15T02:45:00.000Z");
    expect(detectBankName(sample)).toBe("SCB");
  });

  it("parses Krungthai NEXT slip with Thai digits and noisy spacing", () => {
    const sample = `
      Krungthai NEXT
      ๒๘ กุมภาพันธ์ ๒๕๖๙ 18:05 น.
      ยอดโอน 2, 490 . 75 บาท
    `;

    expect(extractAmount(sample)).toBe(2490.75);
    const { transactionDate, dateDetected } = extractTransactionDate(sample);
    expect(dateDetected).toBe(true);
    expect(transactionDate).toBe("2026-02-28T11:05:00.000Z");
    expect(detectBankName(sample)).toBe("Krungthai");
  });

  it("parses English Bangkok Bank slip with Amount label", () => {
    const sample = `
      Bangkok Bank
      Transaction Successful
      05 Mar 2026, 21:15
      Amount 89.00 THB
      Fee 0.00 THB
    `;

    expect(extractAmount(sample)).toBe(89);
    const { transactionDate, dateDetected } = extractTransactionDate(sample);
    expect(dateDetected).toBe(true);
    expect(transactionDate).toBe("2026-03-05T14:15:00.000Z");
    expect(detectBankName(sample)).toBe("Bangkok Bank");
  });

  it("falls back to current date when no date is present", () => {
    const fixedNow = new Date("2026-12-30T10:00:00.000Z");
    const result = extractTransactionDate("จำนวนเงิน 55.00 บาท", fixedNow);
    expect(result.dateDetected).toBe(false);
    expect(result.transactionDate).toBe(fixedNow.toISOString());
  });

  it("produces deterministic SHA-256 slip_hash ignoring minor whitespace differences", async () => {
    const a = await computeSlipHash("โอนเงินสำเร็จ\n  จำนวน: 250.00 บาท\n30 ธ.ค. 69 14:30");
    const b = await computeSlipHash("  โอนเงินสำเร็จ   จำนวน:   250.00 บาท 30 ธ.ค. 69 14:30  ");
    expect(a).toBeTruthy();
    expect(a).toBe(b);
  });

  it("handles OCR dot-instead-of-comma amounts and infers sensible categories", () => {
    expect(extractAmount("Transfer 1.250.50 THB\nFee 0.00")).toBe(1250.5);
    expect(inferCategoryFromSlip("CP ALL 7-Eleven", null)).toBe("อาหาร");
    expect(inferCategoryFromSlip("PTT Station", null)).toBe("เดินทาง");
    expect(inferCategoryFromSlip("ShopeePay Thailand", null)).toBe("ช้อปปิ้ง");
    expect(inferCategoryFromSlip("AIS Fibre Bill", null)).toBe("บิล");
    expect(inferCategoryFromSlip("Random transfer", null)).toBe("ทั่วไป");
  });

  it("extracts recipient name from Krungthai NEXT, K-PLUS, SCB, and English slips", () => {
    const ktbSlip = `
      โอนเงินสำเร็จ
      Krungthai NEXT
      จาก
      นาย อนุภาพ ทดสอบ
      กรุงไทย
      XXX-X-XX123-4
      ไปยัง
      นาย สมชาย ใจดี
      กสิกรไทย
      XXX-X-XX567-8
      จำนวนเงิน 250.00 บาท
    `;
    expect(extractRecipientName(ktbSlip)).toBe("นาย สมชาย ใจดี");
    expect(buildAutoTransactionNote("นาย สมชาย ใจดี", null, "Krungthai")).toBe(
      "โอนให้ นาย สมชาย ใจดี"
    );

    const kplusSlip = `
      โอนเงินสำเร็จ
      30 ธ.ค. 69 14:30 น.
      นาย อนุภาพ ทดสอบ
      ธ.กสิกรไทย
      xxx-x-x1234-x
      นางสาว สมหญิง ใจดี
      ธ.กรุงไทย
      xxx-x-x5678-x
      จำนวน: 500.00 บาท
    `;
    expect(extractRecipientName(kplusSlip)).toBe("นางสาว สมหญิง ใจดี");

    const scbSlip = `
      SCB ไทยพาณิชย์
      จาก
      นาย อนุภาพ ทดสอบ
      ไปยัง บจก. ซีพี ออลล์
      จำนวนเงิน 120.00 บาท
    `;
    expect(extractRecipientName(scbSlip)).toBe("บจก. ซีพี ออลล์");
    expect(buildAutoTransactionNote("บจก. ซีพี ออลล์", "กาแฟ", "SCB")).toBe(
      "โอนให้ บจก. ซีพี ออลล์ (กาแฟ)"
    );

    const engSlip = `
      Bangkok Bank
      From: MR. SENDER ONE
      To: MR. SOMCHAI JAIDEE
      Amount 315.00 THB
    `;
    expect(extractRecipientName(engSlip)).toBe("MR. SOMCHAI JAIDEE");
  });
});
