import { useEffect, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import {
  getCategoriesForType,
  type Transaction,
  type TransactionType,
  type UpdateTransactionInput,
} from "../types";
import { normalizeRecipientKey, rememberRecipientCategory } from "../lib/categoryMemory";
import {
  formatBaht,
  formatTransactionDate,
  isoToLocalDateTimeInput,
  localDateTimeInputToIso,
} from "../lib/format";
import { CategoryIconTile } from "./CategoryBadge";
import { Modal } from "./Modal";

interface TransactionDetailModalProps {
  transaction: Transaction | null;
  saving: boolean;
  deleting: boolean;
  onClose: () => void;
  onSave: (id: string, input: UpdateTransactionInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function TransactionDetailModal({
  transaction,
  saving,
  deleting,
  onClose,
  onSave,
  onDelete,
}: TransactionDetailModalProps) {
  const [type, setType] = useState<TransactionType>("expense");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState("ทั่วไป");
  const [note, setNote] = useState("");
  const [dateTimeInput, setDateTimeInput] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!transaction) return;
    setType(transaction.type);
    setAmountText(String(transaction.amount));
    setCategory(transaction.category);
    setNote(transaction.note ?? "");
    setDateTimeInput(isoToLocalDateTimeInput(transaction.transaction_date));
    setConfirmingDelete(false);
    setError(null);
  }, [transaction]);

  const categories = getCategoriesForType(type);

  function handleTypeSwitch(nextType: TransactionType) {
    setType(nextType);
    const nextCats = getCategoriesForType(nextType);
    if (!nextCats.includes(category)) {
      setCategory(nextCats[0]);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!transaction) return;

    const parsedAmount = Number.parseFloat(amountText.replace(/,/g, "").trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setError(null);
    const trimmedNote = note.trim() ? note.trim() : null;
    if (type === "expense" && normalizeRecipientKey(trimmedNote)) {
      rememberRecipientCategory(trimmedNote, category);
    }

    await onSave(transaction.id, {
      amount: Math.round(parsedAmount * 100) / 100,
      type,
      category: category.trim() || (type === "income" ? "รายรับอื่น" : "ทั่วไป"),
      note: trimmedNote,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
    });
  }

  return (
    <Modal open={Boolean(transaction)} title="รายละเอียดรายการ" onClose={onClose}>
      {transaction && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Top preview summary */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-canvas)] px-3.5 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <CategoryIconTile category={category} size="md" />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[var(--text-ink)]">
                  {note.trim() || category}
                </p>
                <p className="tabular-nums text-xs text-[var(--text-muted)]">
                  {formatTransactionDate(transaction.transaction_date)}
                </p>
              </div>
            </div>
            <span
              className={`tabular-nums shrink-0 text-base font-extrabold ${
                type === "income" ? "text-[var(--income)]" : "text-[var(--text-ink)]"
              }`}
            >
              {type === "income" ? "+" : "-"}
              {formatBaht(transaction.amount)}
            </span>
          </div>

          {/* Type switch (separated income/expense) */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--bg-canvas)] p-1">
            <button
              type="button"
              onClick={() => handleTypeSwitch("expense")}
              aria-pressed={type === "expense"}
              className={`h-11 rounded-lg text-sm font-semibold transition-colors ${
                type === "expense"
                  ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                  : "text-[var(--text-muted)]"
              }`}
            >
              รายจ่าย
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch("income")}
              aria-pressed={type === "income"}
              className={`h-11 rounded-lg text-sm font-semibold transition-colors ${
                type === "income"
                  ? "bg-[var(--bg-surface)] text-[var(--income)] shadow-xs"
                  : "text-[var(--text-muted)]"
              }`}
            >
              รายรับ
            </button>
          </div>

          {/* Separated category chips (>= 44px touch targets) */}
          <div>
            <span className="mb-2 block text-xs font-semibold text-[var(--text-muted)]">
              {type === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย"}
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="เลือกหมวดหมู่">
              {categories.map((cat) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    aria-pressed={active}
                    className={`inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                      active
                        ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span>{cat}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="detail-amount"
                className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
              >
                จำนวนเงิน (บาท)
              </label>
              <input
                id="detail-amount"
                type="text"
                inputMode="decimal"
                required
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                className="tabular-nums h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-base font-bold text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="detail-date"
                className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
              >
                วันและเวลา
              </label>
              <input
                id="detail-date"
                type="datetime-local"
                required
                value={dateTimeInput}
                onChange={(e) => setDateTimeInput(e.target.value)}
                className="tabular-nums h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="detail-note"
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              โอนให้ใคร / โน้ต
            </label>
            <input
              id="detail-note"
              type="text"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-[var(--expense-tint)] px-3.5 py-2.5 text-xs font-medium text-[var(--expense-ink)]"
            >
              {error}
            </p>
          )}

          {/* Save + Safe 2-step Delete inside Detail Sheet */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4">
            {!confirmingDelete ? (
              <button
                type="button"
                disabled={saving || deleting}
                onClick={() => setConfirmingDelete(true)}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[var(--expense-ink)] hover:bg-[var(--expense-tint)] disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                ลบรายการ
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void onDelete(transaction.id)}
                  className="h-11 rounded-xl bg-[var(--expense-over)] px-3.5 text-xs font-bold text-[#FFFFFF] hover:opacity-90 disabled:opacity-50"
                >
                  {deleting ? "กำลังลบ..." : "ยืนยันลบ"}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="h-11 rounded-xl border border-[var(--border-hairline)] px-3 text-xs font-semibold text-[var(--text-muted)]"
                >
                  ยกเลิก
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={saving || deleting}
              className="h-12 rounded-xl bg-[var(--accent)] px-6 text-sm font-bold text-[#FFFFFF] hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {saving ? "กำลังบันทึก..." : "บันทึก"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
