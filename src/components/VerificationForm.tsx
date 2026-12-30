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
      className="rounded-xl border border-[var(--accent-text)]/40 bg-[var(--bg-surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">
            ตรวจสลิปก่อนบันทึก {queueCount > 1 ? `(เหลือ ${queueCount} ใบ)` : ""}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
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
            className="inline-flex h-10 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            ข้าม
          </button>
          {queueCount > 1 && (
            <button
              type="button"
              onClick={onClearAllSlips}
              disabled={submitting}
              className="inline-flex h-10 items-center rounded-lg px-2.5 text-xs font-medium text-[var(--expense-ink)] hover:bg-[var(--expense-tint)]"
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
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--warn-tint)] px-3.5 py-2.5 text-sm text-[var(--warn)]"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {duplicateWarning}
            </span>
            <button
              type="button"
              onClick={onSkipSlip}
              className="h-9 rounded-md border border-[var(--warn-border)]/50 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--warn)]"
            >
              ข้ามใบซ้ำ
            </button>
          </div>
        )}

        <div className="grid gap-5 md:grid-cols-[170px_1fr]">
          <div className="flex items-start justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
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
                <label htmlFor="tx-amount" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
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
                  className="h-11 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 font-mono text-lg font-semibold text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="tx-date" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                  วันและเวลา
                </label>
                <input
                  id="tx-date"
                  type="datetime-local"
                  required
                  value={dateTimeInput}
                  onChange={(e) => setDateTimeInput(e.target.value)}
                  disabled={submitting}
                  className="h-11 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 font-mono text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setType(type === "expense" ? "income" : "expense")}
                className={`h-9 rounded-full border px-3 text-xs font-semibold ${
                  type === "expense"
                    ? "border-[var(--expense)]/40 bg-[var(--expense-tint)] text-[var(--expense-ink)]"
                    : "border-[var(--income)]/40 bg-[var(--income-tint)] text-[var(--accent-ink)]"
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
                      ? "border-[var(--pill-bg)] bg-[var(--pill-bg)] text-[var(--pill-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="tx-note" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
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
                className="h-11 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
              />
            </div>

            {validationError && (
              <p role="alert" className="rounded-lg bg-[var(--expense-tint)] px-3 py-2 text-sm text-[var(--expense-ink)]">
                {validationError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 text-sm font-semibold text-[#FFFFFF] hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {submitting ? "กำลังบันทึก..." : "บันทึก"}
              </button>

              <button
                type="button"
                onClick={() => setShowRawOcr((prev) => !prev)}
                aria-expanded={showRawOcr}
                className="inline-flex h-10 items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)]"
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
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--bg-canvas)] p-3 font-mono text-xs text-[var(--text-ink)]">
                {activeSlip.parsed.rawText.trim() || "(ไม่พบข้อความ)"}
              </pre>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
