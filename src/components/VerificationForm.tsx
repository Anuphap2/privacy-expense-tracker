import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  SkipForward,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_CATEGORIES,
  type CreateTransactionInput,
  type ParsedSlipData,
  type TransactionType,
} from "../types";
import { isoToLocalDateTimeInput, localDateTimeInputToIso } from "../lib/format";
import { buildAutoTransactionNote, inferCategoryFromSlip } from "../lib/slipParser";

export interface QueuedSlipItem {
  queueId: string;
  fileName: string;
  previewUrl: string;
  parsed: ParsedSlipData;
}

interface VerificationFormProps {
  activeSlip: QueuedSlipItem | null;
  queueCount: number;
  submitting: boolean;
  duplicateWarning: string | null;
  onSubmit: (input: CreateTransactionInput) => Promise<void>;
  onSkipSlip: () => void;
  onClearAllSlips: () => void;
}

export function VerificationForm({
  activeSlip,
  queueCount,
  submitting,
  duplicateWarning,
  onSubmit,
  onSkipSlip,
  onClearAllSlips,
}: VerificationFormProps) {
  const [type, setType] = useState<TransactionType>("expense");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState<string>("อาหาร");
  const [note, setNote] = useState("");
  const [dateTimeInput, setDateTimeInput] = useState(() =>
    isoToLocalDateTimeInput(new Date().toISOString())
  );
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (activeSlip) {
      setType("expense");
      setAmountText(activeSlip.parsed.amount !== null ? String(activeSlip.parsed.amount) : "");
      setCategory(
        inferCategoryFromSlip(
          activeSlip.parsed.rawText,
          activeSlip.parsed.recipientName ?? activeSlip.parsed.suggestedNote
        )
      );
      setNote(
        buildAutoTransactionNote(
          activeSlip.parsed.recipientName,
          activeSlip.parsed.suggestedNote,
          activeSlip.parsed.bankName
        ) ?? ""
      );
      setDateTimeInput(isoToLocalDateTimeInput(activeSlip.parsed.transactionDate));
      setShowRawOcr(false);
      setValidationError(null);
    } else {
      setAmountText("");
      setNote("");
      setDateTimeInput(isoToLocalDateTimeInput(new Date().toISOString()));
      setShowRawOcr(false);
      setValidationError(null);
    }
  }, [activeSlip]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const numericAmount = Number.parseFloat(amountText.replace(/,/g, "").trim());
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setValidationError("กรุณากรอกยอดเงินที่มากกว่า 0");
      return;
    }

    const trimmedCategory = category.trim() || "ทั่วไป";
    setValidationError(null);

    await onSubmit({
      amount: Math.round(numericAmount * 100) / 100,
      type,
      category: trimmedCategory,
      note: note.trim() ? note.trim() : null,
      slip_hash: activeSlip?.parsed.slipHash ?? null,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
    });

    if (!activeSlip) {
      setAmountText("");
      setNote("");
      setDateTimeInput(isoToLocalDateTimeInput(new Date().toISOString()));
    }
  }

  return (
    <section
      aria-label={activeSlip ? "ตรวจสอบข้อมูลจากสลิปก่อนบันทึก" : "บันทึกรายการด้วยตนเอง"}
      className="border border-[#141413] bg-[#FFFFFF]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8D8D2] bg-[#EFEFEA] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[#141413]">
            {activeSlip
              ? `ตรวจสอบสลิปก่อนบันทึก (เหลือในคิว ${queueCount} ใบ)`
              : "บันทึกรายการใหม่ (กรอกเองหรืออัปโหลดสลิปด้านบน)"}
          </h2>
          {activeSlip && (
            <p className="mt-0.5 text-xs text-[#57564F]">
              ไฟล์: {activeSlip.fileName}
              {activeSlip.parsed.bankName ? ` (${activeSlip.parsed.bankName})` : ""}
              {typeof activeSlip.parsed.durationMs === "number"
                ? ` | ${(activeSlip.parsed.durationMs / 1000).toFixed(1)} วิ`
                : ""}
              {!activeSlip.parsed.dateDetected ? " | ไม่พบวันที่ในสลิป ใช้เวลาปัจจุบันแทน" : ""}
            </p>
          )}
        </div>

        {activeSlip && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSkipSlip}
              disabled={submitting}
              className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#141413] hover:bg-[#F7F7F5] disabled:opacity-50"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              ข้ามใบนี้
            </button>
            {queueCount > 1 && (
              <button
                type="button"
                onClick={onClearAllSlips}
                disabled={submitting}
                aria-label="ล้างคิวสลิปทั้งหมด"
                className="inline-flex h-11 items-center gap-1 rounded-sm border border-[#B91C1C]/40 bg-[#FEF2F2] px-3 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                ล้างคิว
              </button>
            )}
          </div>
        )}
      </div>

      <div className="p-4">
        {duplicateWarning && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 border border-[#D97706] bg-[#FFFBEB] px-3.5 py-2.5 text-sm text-[#92400E]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{duplicateWarning}</span>
            </div>
            {activeSlip && (
              <button
                type="button"
                onClick={onSkipSlip}
                className="h-9 rounded-sm border border-[#D97706] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#92400E] hover:bg-[#FEF3C7]"
              >
                ข้ามสลิปซ้ำนี้
              </button>
            )}
          </div>
        )}

        <div className={activeSlip ? "grid gap-5 md:grid-cols-[200px_1fr]" : ""}>
          {activeSlip && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-center border border-[#D8D8D2] bg-[#F7F7F5] p-2">
                <img
                  src={activeSlip.previewUrl}
                  alt={`ตัวอย่างสลิป ${activeSlip.fileName}`}
                  width={200}
                  height={280}
                  className="max-h-72 w-auto object-contain"
                />
              </div>
              {activeSlip.parsed.slipHash && (
                <p className="truncate font-mono text-[11px] text-[#57564F]" title={activeSlip.parsed.slipHash}>
                  SHA-256: {activeSlip.parsed.slipHash.slice(0, 14)}...
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <fieldset>
              <legend className="mb-1.5 block text-xs font-semibold text-[#57564F]">
                ประเภทรายการ
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setType("expense")}
                  aria-pressed={type === "expense"}
                  className={`h-11 rounded-sm border text-sm font-semibold transition-colors ${
                    type === "expense"
                      ? "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
                      : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F] hover:bg-[#F7F7F5]"
                  }`}
                >
                  รายจ่าย
                </button>
                <button
                  type="button"
                  onClick={() => setType("income")}
                  aria-pressed={type === "income"}
                  className={`h-11 rounded-sm border text-sm font-semibold transition-colors ${
                    type === "income"
                      ? "border-[#15803D] bg-[#F0FDF4] text-[#166534]"
                      : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F] hover:bg-[#F7F7F5]"
                  }`}
                >
                  รายรับ
                </button>
              </div>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="tx-amount" className="mb-1.5 block text-xs font-semibold text-[#57564F]">
                  ยอดเงิน (บาท)
                </label>
                <input
                  id="tx-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  placeholder="0.00"
                  disabled={submitting}
                  className="h-11 w-full rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 font-mono text-base font-semibold text-[#141413] placeholder:text-[#8A8980] focus:border-[#166534] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="tx-date" className="mb-1.5 block text-xs font-semibold text-[#57564F]">
                  วันและเวลา (เวลาไทย)
                </label>
                <input
                  id="tx-date"
                  type="datetime-local"
                  required
                  value={dateTimeInput}
                  onChange={(e) => setDateTimeInput(e.target.value)}
                  disabled={submitting}
                  className="h-11 w-full rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 font-mono text-sm text-[#141413] focus:border-[#166534] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[#57564F]">หมวดหมู่</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="เลือกหมวดหมู่ด่วน">
                {DEFAULT_CATEGORIES.map((cat) => {
                  const selected = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      aria-pressed={selected}
                      className={`h-11 rounded-sm border px-3 text-sm font-medium transition-colors ${
                        selected
                          ? "border-[#141413] bg-[#141413] text-[#FFFFFF]"
                          : "border-[#D8D8D2] bg-[#FFFFFF] text-[#141413] hover:bg-[#EFEFEA]"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="tx-note" className="mb-1.5 block text-xs font-semibold text-[#57564F]">
                บันทึกเพิ่มเติม (ไม่บังคับ)
              </label>
              <input
                id="tx-note"
                type="text"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="เช่น กาแฟตอนเช้า, ค่าเดินทาง BTS"
                disabled={submitting}
                className="h-11 w-full rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-sm text-[#141413] placeholder:text-[#8A8980] focus:border-[#166534] focus:outline-none"
              />
            </div>

            {validationError && (
              <p role="alert" className="border border-[#B91C1C] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">
                {validationError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-11 min-w-[180px] flex-1 items-center justify-center gap-2 rounded-sm bg-[#166534] px-5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#14532D] active:bg-[#0F3F22] disabled:opacity-60 sm:flex-none"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {submitting ? "กำลังบันทึก..." : "ยืนยันบันทึกลง D1"}
              </button>

              {activeSlip && (
                <button
                  type="button"
                  onClick={() => setShowRawOcr((prev) => !prev)}
                  aria-expanded={showRawOcr}
                  className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#F7F7F5] px-3 text-xs font-medium text-[#57564F] hover:text-[#141413]"
                >
                  {showRawOcr ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                  Raw OCR Text
                </button>
              )}
            </div>

            {activeSlip && showRawOcr && (
              <div className="border border-[#D8D8D2] bg-[#F7F7F5] p-3">
                <p className="mb-1.5 text-xs font-semibold text-[#57564F]">
                  ข้อความดิบที่อ่านได้จาก OCR (สำหรับตรวจสอบ/Debug)
                </p>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#141413]">
                  {activeSlip.parsed.rawText.trim() || "(ไม่พบข้อความจากภาพนี้)"}
                </pre>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
