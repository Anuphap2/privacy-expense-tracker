import { useEffect, useState, type FormEvent } from "react";
import {
  DEFAULT_CATEGORIES,
  type Transaction,
  type TransactionType,
  type UpdateTransactionInput,
} from "../types";
import { isoToLocalDateTimeInput, localDateTimeInputToIso } from "../lib/format";
import { Modal } from "./Modal";

interface EditTransactionModalProps {
  transaction: Transaction | null;
  saving: boolean;
  onClose: () => void;
  onSave: (id: string, input: UpdateTransactionInput) => Promise<void>;
}

const EDIT_CATEGORIES = DEFAULT_CATEGORIES.filter((c) => c !== "อื่นๆ");

export function EditTransactionModal({
  transaction,
  saving,
  onClose,
  onSave,
}: EditTransactionModalProps) {
  const [type, setType] = useState<TransactionType>("expense");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState("ทั่วไป");
  const [note, setNote] = useState("");
  const [dateTimeInput, setDateTimeInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!transaction) return;
    setType(transaction.type);
    setAmountText(String(transaction.amount));
    setCategory(transaction.category);
    setNote(transaction.note ?? "");
    setDateTimeInput(isoToLocalDateTimeInput(transaction.transaction_date));
    setError(null);
  }, [transaction]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!transaction) return;

    const parsedAmount = Number.parseFloat(amountText.replace(/,/g, "").trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setError(null);
    await onSave(transaction.id, {
      amount: Math.round(parsedAmount * 100) / 100,
      type,
      category: category.trim() || "ทั่วไป",
      note: note.trim() ? note.trim() : null,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
    });
  }

  return (
    <Modal open={Boolean(transaction)} title="แก้ไขรายการ" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--bg-canvas)] p-1">
          <button
            type="button"
            onClick={() => setType("expense")}
            aria-pressed={type === "expense"}
            className={`h-10 rounded-md text-sm font-semibold ${
              type === "expense"
                ? "bg-[var(--bg-surface)] text-[var(--expense)] shadow-xs"
                : "text-[var(--text-muted)]"
            }`}
          >
            รายจ่าย
          </button>
          <button
            type="button"
            onClick={() => setType("income")}
            aria-pressed={type === "income"}
            className={`h-10 rounded-md text-sm font-semibold ${
              type === "income"
                ? "bg-[var(--bg-surface)] text-[var(--income)] shadow-xs"
                : "text-[var(--text-muted)]"
            }`}
          >
            รายรับ
          </button>
        </div>

        <div>
          <label htmlFor="edit-amount" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            จำนวนเงิน (บาท)
          </label>
          <input
            id="edit-amount"
            type="text"
            inputMode="decimal"
            required
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            className="h-12 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 font-mono text-lg font-semibold text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">หมวดหมู่</span>
          <div className="flex flex-wrap gap-1.5">
            {EDIT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                aria-pressed={category === cat}
                className={`h-9 rounded-full border px-3 text-xs font-medium ${
                  category === cat
                    ? "border-[var(--pill-bg)] bg-[var(--pill-bg)] text-[var(--pill-ink)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="edit-note" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            โอนให้ใคร / โน้ต
          </label>
          <input
            id="edit-note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="h-11 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="edit-date" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            วันและเวลา
          </label>
          <input
            id="edit-date"
            type="datetime-local"
            required
            value={dateTimeInput}
            onChange={(e) => setDateTimeInput(e.target.value)}
            className="h-11 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 font-mono text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-[var(--expense-tint)] px-3 py-2 text-sm text-[var(--expense-ink)]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-11 rounded-lg bg-[var(--accent)] px-5 text-sm font-semibold text-[#FFFFFF] hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {saving ? "กำลังบันทึก..." : "บันทึก"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
