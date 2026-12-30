import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, SkipForward } from "lucide-react";
import {
  getCategoriesForType,
  type CreateTransactionInput,
  type ParsedSlipData,
  type TransactionType,
} from "../types";
import { lookupRememberedCategory, rememberRecipientCategory } from "../lib/categoryMemory";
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
    const builtNote =
      buildAutoTransactionNote(
        activeSlip.parsed.recipientName,
        activeSlip.parsed.suggestedNote,
        activeSlip.parsed.bankName
      ) ?? "";
    setNote(builtNote);
    const remembered = lookupRememberedCategory(builtNote);
    setCategory(
      remembered ??
        inferCategoryFromSlip(
          activeSlip.parsed.rawText,
          activeSlip.parsed.recipientName ?? activeSlip.parsed.suggestedNote
        )
    );
    setDateTimeInput(isoToLocalDateTimeInput(activeSlip.parsed.transactionDate));
    setShowRawOcr(false);
    setValidationError(null);
  }, [activeSlip]);

  const categories = getCategoriesForType(type);

  function handleToggleType() {
    const nextType: TransactionType = type === "expense" ? "income" : "expense";
    setType(nextType);
    const nextCats = getCategoriesForType(nextType);
    if (!nextCats.includes(category)) {
      setCategory(nextCats[0]);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const numericAmount = Number.parseFloat(amountText.replace(/,/g, "").trim());
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setValidationError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setValidationError(null);
    const finalNote = note.trim() ? note.trim() : null;
    if (type === "expense") {
      rememberRecipientCategory(finalNote, category);
    }

    await onSubmit({
      amount: Math.round(numericAmount * 100) / 100,
      type,
      category: category.trim() || (type === "income" ? "รายรับอื่น" : "ทั่วไป"),
      note: finalNote,
      slip_hash: activeSlip.parsed.slipHash ?? null,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
    });
  }

  return (
    <section
      aria-label="ตรวจสอบสลิปก่อนบันทึก"
      className="cozy-card rounded-2xl border-[var(--accent-text)]/40"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-ink)]">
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
            className="inline-flex h-11 items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
            ข้าม
          </button>
          {queueCount > 1 && (
            <button
              type="button"
              onClick={onClearAllSlips}
              disabled={submitting}
              className="inline-flex h-11 items-center rounded-xl px-3 text-xs font-semibold text-[var(--expense-ink)] hover:bg-[var(--expense-tint)]"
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
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--warn-tint)] px-3.5 py-2.5 text-sm text-[var(--warn)]"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {duplicateWarning}
            </span>
            <button
              type="button"
              onClick={onSkipSlip}
              className="h-11 rounded-lg border border-[var(--warn-border)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--warn)]"
            >
              ข้ามใบซ้ำ
            </button>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-[150px_1fr]">
          <div className="flex items-start justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
            <img
              src={activeSlip.previewUrl}
              alt={`ตัวอย่างสลิป ${activeSlip.fileName}`}
              width={150}
              height={220}
              className="max-h-56 w-auto object-contain"
            />
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="tx-amount"
                  className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
                >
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
                  className="tabular-nums h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-lg font-bold text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="tx-date"
                  className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
                >
                  วันและเวลา
                </label>
                <input
                  id="tx-date"
                  type="datetime-local"
                  required
                  value={dateTimeInput}
                  onChange={(e) => setDateTimeInput(e.target.value)}
                  disabled={submitting}
                  className="tabular-nums h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleType}
                className={`h-11 rounded-full border px-3.5 text-xs font-bold ${
                  type === "expense"
                    ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-ink)]"
                    : "border-[var(--income)]/40 bg-[var(--income-tint)] text-[var(--accent-ink)]"
                }`}
              >
                {type === "expense" ? "รายจ่าย" : "รายรับ"}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  aria-pressed={category === cat}
                  className={`h-11 rounded-full border px-3.5 text-xs font-semibold ${
                    category === cat
                      ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div>
              <label
                htmlFor="tx-note"
                className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
              >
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
                className="h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
              />
            </div>

            {validationError && (
              <p
                role="alert"
                className="rounded-xl bg-[var(--expense-tint)] px-3.5 py-2.5 text-sm text-[var(--expense-ink)]"
              >
                {validationError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-6 text-sm font-bold text-[#FFFFFF] hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {submitting ? "กำลังบันทึก..." : "บันทึก"}
              </button>

              <button
                type="button"
                onClick={() => setShowRawOcr((prev) => !prev)}
                aria-expanded={showRawOcr}
                className="inline-flex h-11 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-ink)]"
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
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-ink)]">
                {activeSlip.parsed.rawText.trim() || "(ไม่พบข้อความ)"}
              </pre>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
