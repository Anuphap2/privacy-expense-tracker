import { useEffect, useState, type FormEvent } from "react";
import {
  getCategoriesForType,
  type CreateTransactionInput,
  type ParsedSlipData,
  type TransactionType,
} from "../types";
import { lookupRememberedCategory, rememberRecipientCategory } from "../lib/categoryMemory";
import { isoToLocalDateTimeInput, localDateTimeInputToIso } from "../lib/format";
import { buildAutoTransactionNote, inferCategoryFromSlip } from "../lib/slipParser";
import { CategoryPicker, TypeSwitch } from "./FormParts";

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
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [note, setNote] = useState("");
  const [dateTimeInput, setDateTimeInput] = useState(() =>
    isoToLocalDateTimeInput(new Date().toISOString())
  );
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
    setCategoryPicked(remembered !== null);
    setCategory(
      remembered ??
        inferCategoryFromSlip(
          activeSlip.parsed.rawText,
          activeSlip.parsed.recipientName ?? activeSlip.parsed.suggestedNote
        )
    );
    setDateTimeInput(isoToLocalDateTimeInput(activeSlip.parsed.transactionDate));
    setValidationError(null);
  }, [activeSlip]);

  const pending = type === "expense" && category === "ทั่วไป" && !categoryPicked;

  function handleSwitchType(nextType: TransactionType) {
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
    if (type === "expense" && !pending) {
      rememberRecipientCategory(finalNote, category);
    }

    await onSubmit({
      amount: Math.round(numericAmount * 100) / 100,
      type,
      category: category.trim() || (type === "income" ? "รายรับอื่น" : "ทั่วไป"),
      note: finalNote,
      slip_hash: activeSlip.parsed.slipHash ?? null,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
      category_confirmed: !pending,
    });
  }

  return (
    <section aria-label="ตรวจสลิปก่อนบันทึก" className="mx-4 mb-4 rounded-2xl bg-[var(--bg-subtle)] p-4 lg:mx-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold">
            {activeSlip.parsed.amount === null ? "อ่านยอดเงินไม่ออก" : "ตรวจแล้วกดบันทึก"}
          </h2>
          <p className="text-[15px] text-[var(--text-muted)]">
            {activeSlip.parsed.amount === null ? "ดูในรูปแล้วใส่ยอดให้หน่อย" : "แก้ได้ถ้าตรงไหนไม่ถูก"}
            {queueCount > 1 && ` เหลือ ${queueCount} ใบ`}
          </p>
        </div>
        <button type="button" onClick={onSkipSlip} disabled={submitting} className="btn btn-text -mt-1 -mr-1">
          ข้ามใบนี้
        </button>
      </div>

      {duplicateWarning && (
        <p role="alert" className="mt-3 rounded-xl bg-[var(--warn-tint)] px-3.5 py-2.5 text-[15px] text-[var(--warn)]">
          {duplicateWarning} กดข้ามใบนี้ได้เลย
        </p>
      )}

      <div className="mt-3 grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
        <a
          href={activeSlip.previewUrl}
          target="_blank"
          rel="noreferrer"
          aria-label="เปิดรูปสลิปเต็ม"
          className="flex justify-center self-start overflow-hidden rounded-xl bg-[var(--bg-surface)]"
        >
          <img
            src={activeSlip.previewUrl}
            alt={`สลิป ${activeSlip.fileName}`}
            width={140}
            height={220}
            className="max-h-56 w-auto object-contain"
          />
        </a>

        <form onSubmit={handleSubmit} className="space-y-3.5 [&_.chip:not([aria-pressed=true])]:bg-[var(--bg-surface)] [&_.field]:bg-[var(--bg-surface)]">
          <TypeSwitch value={type} disabled={submitting} onChange={handleSwitchType} />
          <div>
            <label htmlFor="tx-amount" className="label">
              กี่บาท
            </label>
            <input
              id="tx-amount"
              type="text"
              inputMode="decimal"
              required
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              placeholder="0"
              disabled={submitting}
              className="field"
              style={{ height: 56, fontSize: 24, fontWeight: 700 }}
            />
          </div>
          <div>
            <label htmlFor="tx-note" className="label">
              จ่ายให้ใคร หรือค่าอะไร
            </label>
            <input
              id="tx-note"
              type="text"
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={submitting}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="tx-date" className="label">
              วันและเวลา
            </label>
            <input
              id="tx-date"
              type="datetime-local"
              required
              value={dateTimeInput}
              onChange={(event) => setDateTimeInput(event.target.value)}
              disabled={submitting}
              className="field"
            />
          </div>
          <div>
            <p className="label">หมวด</p>
            <CategoryPicker
              type={type}
              value={pending ? null : category}
              disabled={submitting}
              onChange={(next) => {
                setCategory(next);
                setCategoryPicked(true);
              }}
            />
          </div>

          {validationError && (
            <p role="alert" className="form-error">
              {validationError}
            </p>
          )}

          <button type="submit" disabled={submitting} className="btn btn-primary w-full">
            {submitting ? "กำลังบันทึก" : "บันทึก"}
          </button>

          <details className="text-[15px]">
            <summary className="flex min-h-11 items-center font-medium text-[var(--text-muted)]">
              ข้อความที่อ่านได้จากรูป
            </summary>
            <pre className="max-h-40 overflow-auto rounded-xl bg-[var(--bg-surface)] p-3 font-[inherit] text-[13px] break-words whitespace-pre-wrap">
              {activeSlip.parsed.rawText.trim() || "ไม่เจอข้อความในรูปนี้"}
            </pre>
          </details>
          {queueCount > 1 && (
            <button
              type="button"
              onClick={onClearAllSlips}
              disabled={submitting}
              className="btn btn-danger-text w-full"
            >
              ข้ามทั้ง {queueCount} ใบ
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
