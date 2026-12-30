import { useEffect, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import {
  getCategoriesForType,
  isUncategorizedExpense,
  UNCATEGORIZED_LABEL,
  type Transaction,
  type TransactionType,
  type UpdateTransactionInput,
} from "../types";
import { normalizeRecipientKey, rememberRecipientCategory } from "../lib/categoryMemory";
import {
  formatNumberInputFromValue,
  formatTransactionDate,
  isoToLocalDateTimeInput,
  localDateTimeInputToIso,
  parseAmountInput,
} from "../lib/format";
import { AmountInput, CategoryPicker, TypeSwitch } from "./FormParts";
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
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [note, setNote] = useState("");
  const [dateTimeInput, setDateTimeInput] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!transaction) return;
    setType(transaction.type);
    setAmountText(formatNumberInputFromValue(transaction.amount));
    setCategory(transaction.category);
    setCategoryPicked(!isUncategorizedExpense(transaction));
    setNote(transaction.note ?? "");
    setDateTimeInput(isoToLocalDateTimeInput(transaction.transaction_date));
    setConfirmingDelete(false);
    setError(null);
  }, [transaction]);

  const pending = type === "expense" && category === "ทั่วไป" && !categoryPicked;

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

    const parsedAmount = parseAmountInput(amountText);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setError(null);
    const trimmedNote = note.trim() ? note.trim() : null;
    if (type === "expense" && !pending && normalizeRecipientKey(trimmedNote)) {
      rememberRecipientCategory(trimmedNote, category);
    }

    await onSave(transaction.id, {
      amount: Math.round(parsedAmount * 100) / 100,
      type,
      category: category.trim() || (type === "income" ? "รายรับอื่น" : "ทั่วไป"),
      note: trimmedNote,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
      category_confirmed: !pending,
    });
  }

  return (
    <Modal open={Boolean(transaction)} title="แก้รายการ" onClose={onClose}>
      {transaction && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <TypeSwitch value={type} disabled={saving || deleting} onChange={handleTypeSwitch} />

          <div>
            <label htmlFor="detail-amount" className="label">
              กี่บาท
            </label>
            <AmountInput
              id="detail-amount"
              value={amountText}
              onChange={setAmountText}
              required
              disabled={saving || deleting}
            />
          </div>

          <div>
            <p className="label">
              หมวด
              {pending && <span className="ml-2 text-[var(--warn)]">{UNCATEGORIZED_LABEL}</span>}
            </p>
            <CategoryPicker
              type={type}
              value={pending ? null : category}
              disabled={saving || deleting}
              onChange={(next) => {
                setCategory(next);
                setCategoryPicked(true);
              }}
            />
          </div>

          <div>
            <label htmlFor="detail-note" className="label">
              {type === "income" ? "ได้จากใคร" : "จ่ายให้ใคร หรือค่าอะไร"}
            </label>
            <input
              id="detail-note"
              type="text"
              maxLength={300}
              disabled={saving || deleting}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="field"
            />
          </div>

          <div>
            <label htmlFor="detail-date" className="label">
              วันและเวลา
            </label>
            <input
              id="detail-date"
              type="datetime-local"
              required
              disabled={saving || deleting}
              value={dateTimeInput}
              onChange={(event) => setDateTimeInput(event.target.value)}
              className="field"
            />
            {dateTimeInput && (
              <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                เวลาไทย: {formatTransactionDate(localDateTimeInputToIso(dateTimeInput))}
              </p>
            )}
          </div>

          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}

          <button type="submit" disabled={saving || deleting} className="btn btn-primary w-full">
            {saving ? "กำลังบันทึก" : "บันทึก"}
          </button>

          {!confirmingDelete ? (
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => setConfirmingDelete(true)}
              className="btn btn-danger-text w-full"
            >
              <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
              ลบรายการนี้
            </button>
          ) : (
            <div role="group" aria-label="ยืนยันการลบ" className="grid grid-cols-2 gap-2">
              <button
                type="button"
                autoFocus
                disabled={deleting}
                onClick={() => setConfirmingDelete(false)}
                className="btn btn-quiet"
              >
                ไม่ลบ
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void onDelete(transaction.id)}
                className="btn btn-danger"
              >
                {deleting ? "กำลังลบ" : "ลบเลย"}
              </button>
            </div>
          )}
        </form>
      )}
    </Modal>
  );
}
