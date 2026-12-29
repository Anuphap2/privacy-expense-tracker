import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, SkipForward } from "lucide-react";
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
  activeSlip: QueuedSlipItem;
  queueCount: number;
  submitting: boolean;
  duplicateWarning: string | null;
  onSubmit: (input: CreateTransactionInput) => Promise<boolean>;
  onSkipSlip: () => void;
  onClearAllSlips: () => void;
}

const PICK_CATEGORIES = DEFAULT_CATEGORIES.filter((c) => c !== "อื่นๆ");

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
  const [category, setCategory] = useState<string>("ทั่วไป");
  const [note, setNote] = useState("");
  const [dateTimeInput, setDateTimeInput] = useState(() =>
    isoToLocalDateTimeInput(new Date().toISOString())
  );
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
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
  }, [activeSlip]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const numericAmount = Number.parseFloat(amountText.replace(/,/g, "").trim());
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setValidationError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setValidationError(null);
    await onSubmit({
      amount: Math.round(numericAmount * 100) / 100,
      type,
      category: category.trim() || "ทั่วไป",
      note: note.trim() ? note.trim() : null,
      slip_hash: activeSlip.parsed.slipHash ?? null,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
    });
  }

  return (
    <section
      aria-label="ตรวจสอบสลิปก่อนบันทึก"
      className="rounded-xl border border-[#166534]/40 bg-[#FFFFFF]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4DE] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[#181816]">
            ตรวจสลิปก่อนบันทึก {queueCount > 1 ? `(เหลือ ${queueCount} ใบ)` : ""}
          </h2>
          <p className="text-xs text-[#66655E]">
            {activeSlip.parsed.amount === null
              ? "อ่านยอดเงินจากรูปนี้ไม่ได้ กรุณากรอกยอดแล้วกดบันทึก"
              : activeSlip.fileName}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSkipSlip}
            disabled={submitting}
            className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#E4E4DE] bg-[#FFFFFF] px-3 text-xs font-medium text-[#181816] hover:bg-[#F6F6F3] disabled:opacity-50"
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            ข้าม
          </button>
          {queueCount > 1 && (
            <button
              type="button"
              onClick={onClearAllSlips}
              disabled={submitting}
              className="inline-flex h-10 items-center rounded-lg px-2.5 text-xs font-medium text-[#991B1B] hover:bg-[#FDF2F2]"
            >
              ข้ามทั้งหมด
            </button>
          )}
        </div>
      </div>

      <div className="p-4">
        {duplicateWarning && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FFFBEB] px-3.5 py-2.5 text-sm text-[#92400E]"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {duplicateWarning}
            </span>
            <button
              type="button"
              onClick={onSkipSlip}
              className="h-9 rounded-md border border-[#D97706]/50 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#92400E]"
            >
              ข้ามใบซ้ำ
            </button>
          </div>
        )}

        <div className="grid gap-5 md:grid-cols-[170px_1fr]">
          <div className="flex items-start justify-center rounded-lg border border-[#E4E4DE] bg-[#F6F6F3] p-2">
            <img
              src={activeSlip.previewUrl}
              alt={`ตัวอย่างสลิป ${activeSlip.fileName}`}
              width={170}
              height={240}
              className="max-h-60 w-auto object-contain"
            />
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="tx-amount" className="mb-1 block text-xs font-medium text-[#66655E]">
                  จำนวนเงิน (บาท)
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
                  className="h-11 w-full rounded-lg border border-[#E4E4DE] px-3 font-mono text-lg font-semibold text-[#181816] focus:border-[#166534] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="tx-date" className="mb-1 block text-xs font-medium text-[#66655E]">
                  วันและเวลา
                </label>
                <input
                  id="tx-date"
                  type="datetime-local"
                  required
                  value={dateTimeInput}
                  onChange={(e) => setDateTimeInput(e.target.value)}
                  disabled={submitting}
                  className="h-11 w-full rounded-lg border border-[#E4E4DE] px-3 font-mono text-sm text-[#181816] focus:border-[#166534] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setType(type === "expense" ? "income" : "expense")}
                className={`h-9 rounded-full border px-3 text-xs font-semibold ${
                  type === "expense"
                    ? "border-[#B91C1C]/40 bg-[#FDF2F2] text-[#991B1B]"
                    : "border-[#15803D]/40 bg-[#EDF7F0] text-[#14532D]"
                }`}
              >
                {type === "expense" ? "รายจ่าย" : "รายรับ"}
              </button>
              {PICK_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  aria-pressed={category === cat}
                  className={`h-9 rounded-full border px-3 text-xs font-medium ${
                    category === cat
                      ? "border-[#181816] bg-[#181816] text-[#FFFFFF]"
                      : "border-[#E4E4DE] bg-[#FFFFFF] text-[#181816] hover:bg-[#F6F6F3]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="tx-note" className="mb-1 block text-xs font-medium text-[#66655E]">
                โอนให้ใคร / โน้ต
              </label>
              <input
                id="tx-note"
                type="text"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="เช่น โอนให้ ร้านกาแฟ"
                disabled={submitting}
                className="h-11 w-full rounded-lg border border-[#E4E4DE] px-3 text-sm text-[#181816] focus:border-[#166534] focus:outline-none"
              />
            </div>

            {validationError && (
              <p role="alert" className="rounded-lg bg-[#FDF2F2] px-3 py-2 text-sm text-[#991B1B]">
                {validationError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#166534] px-5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#14532D] disabled:opacity-60"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {submitting ? "กำลังบันทึก..." : "บันทึก"}
              </button>

              <button
                type="button"
                onClick={() => setShowRawOcr((prev) => !prev)}
                aria-expanded={showRawOcr}
                className="inline-flex h-10 items-center gap-1 text-xs font-medium text-[#66655E] hover:text-[#181816]"
              >
                {showRawOcr ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
                ข้อความที่อ่านได้
              </button>
            </div>

            {showRawOcr && (
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#F6F6F3] p-3 font-mono text-xs text-[#181816]">
                {activeSlip.parsed.rawText.trim() || "(ไม่พบข้อความ)"}
              </pre>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
