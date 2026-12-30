import { useEffect, useState, type FormEvent } from "react";
import { Calendar } from "lucide-react";
import {
  getCategoriesForType,
  type CreateTransactionInput,
  type TransactionType,
} from "../types";
import { isoToLocalDateTimeInput, localDateTimeInputToIso } from "../lib/format";
import { Modal } from "./Modal";

interface QuickEntryModalProps {
  open: boolean;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (input: CreateTransactionInput) => Promise<boolean>;
}

export function QuickEntryModal({
  open,
  submitting,
  onClose,
  onSubmit,
}: QuickEntryModalProps) {
  const [type, setType] = useState<TransactionType>("expense");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState<string>("อาหาร");
  const [note, setNote] = useState("");
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [dateTimeInput, setDateTimeInput] = useState(() =>
    isoToLocalDateTimeInput(new Date().toISOString())
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType("expense");
    setAmountText("");
    setCategory("อาหาร");
    setNote("");
    setShowDatePicker(false);
    setDateTimeInput(isoToLocalDateTimeInput(new Date().toISOString()));
    setError(null);
  }, [open]);

  const categories = getCategoriesForType(type);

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
      setError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setError(null);
    const saved = await onSubmit({
      amount: Math.round(numericAmount * 100) / 100,
      type,
      category: category.trim() || (type === "income" ? "รายรับอื่น" : "ทั่วไป"),
      note: note.trim() ? note.trim() : null,
      slip_hash: null,
      transaction_date: showDatePicker
        ? localDateTimeInputToIso(dateTimeInput)
        : new Date().toISOString(),
    });

    if (saved) {
      onClose();
    }
  }

  return (
    <Modal open={open} title="จดรายการใหม่" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--bg-canvas)] p-1">
          <button
            type="button"
            onClick={() => handleSwitchType("expense")}
            aria-pressed={type === "expense"}
            className={`h-11 rounded-lg text-sm font-semibold transition-colors ${
              type === "expense"
                ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
            }`}
          >
            รายจ่าย
          </button>
          <button
            type="button"
            onClick={() => handleSwitchType("income")}
            aria-pressed={type === "income"}
            className={`h-11 rounded-lg text-sm font-semibold transition-colors ${
              type === "income"
                ? "bg-[var(--bg-surface)] text-[var(--income)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
            }`}
          >
            รายรับ
          </button>
        </div>

        <div>
          <label
            htmlFor="quick-amount"
            className="mb-1.5 block text-xs font-semibold text-[var(--text-muted)]"
          >
            จำนวนเงิน (บาท)
          </label>
          <input
            id="quick-amount"
            type="text"
            inputMode="decimal"
            autoFocus
            required
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            placeholder="0.00"
            disabled={submitting}
            className="tabular-nums h-14 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-2xl font-bold text-[var(--text-ink)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-[var(--text-muted)]">
            {type === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย"}
          </span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="เลือกหมวดหมู่">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                aria-pressed={category === cat}
                className={`h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${
                  category === cat
                    ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="quick-note"
            className="mb-1.5 block text-xs font-semibold text-[var(--text-muted)]"
          >
            {type === "income" ? "ได้รับจากใคร / โน้ต (ไม่บังคับ)" : "โอนให้ใคร / โน้ต (ไม่บังคับ)"}
          </label>
          <input
            id="quick-note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={type === "income" ? "เช่น พ่อโอน, เงินเดือน" : "เช่น กาแฟ, ข้าวเที่ยง"}
            disabled={submitting}
            className="h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none"
          />
        </div>

        <div>
          {!showDatePicker ? (
            <button
              type="button"
              onClick={() => setShowDatePicker(true)}
              className="inline-flex h-11 items-center gap-1.5 rounded-xl px-1 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-ink)]"
            >
              <Calendar className="h-4 w-4" aria-hidden="true" />
              ใช้วันเวลาตอนนี้ (แตะเพื่อเปลี่ยน)
            </button>
          ) : (
            <div>
              <label
                htmlFor="quick-date"
                className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
              >
                วันและเวลา
              </label>
              <input
                id="quick-date"
                type="datetime-local"
                value={dateTimeInput}
                onChange={(e) => setDateTimeInput(e.target.value)}
                disabled={submitting}
                className="tabular-nums h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
              />
            </div>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-[var(--expense-tint)] px-3.5 py-2.5 text-sm text-[var(--expense-ink)]"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="h-12 w-full rounded-xl bg-[var(--accent)] text-sm font-bold text-[#FFFFFF] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
        >
          {submitting ? "กำลังบันทึก..." : "บันทึก"}
        </button>
      </form>
    </Modal>
  );
}
