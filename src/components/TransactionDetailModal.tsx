import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeftRight, Trash2 } from "lucide-react";
import {
  getCategoriesForType,
  isTransferTransaction,
  isUncategorizedExpense,
  TRANSFER_CATEGORY,
  UNCATEGORIZED_LABEL,
  type EntryMode,
  type Transaction,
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
  const [mode, setMode] = useState<EntryMode>("expense");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState("ทั่วไป");
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [note, setNote] = useState("");
  const [dateTimeInput, setDateTimeInput] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!transaction) return;
    const transfer = isTransferTransaction(transaction);
    setMode(transfer ? "transfer" : transaction.type);
    setAmountText(formatNumberInputFromValue(transaction.amount));
    setCategory(transfer ? TRANSFER_CATEGORY : transaction.category);
    setCategoryPicked(transfer || !isUncategorizedExpense(transaction));
    setNote(transaction.note ?? "");
    setDateTimeInput(isoToLocalDateTimeInput(transaction.transaction_date));
    setConfirmingDelete(false);
    setError(null);
  }, [transaction]);

  const pending = mode === "expense" && category === "ทั่วไป" && !categoryPicked;

  function handleModeSwitch(nextMode: EntryMode) {
    setMode(nextMode);
    if (nextMode === "transfer") {
      setCategory(TRANSFER_CATEGORY);
      setCategoryPicked(true);
      return;
    }
    const nextCats = getCategoriesForType(nextMode);
    if (!nextCats.includes(category)) {
      setCategory(nextCats[0]);
      setCategoryPicked(true);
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
    const isTransfer = mode === "transfer";
    const txType = mode === "income" ? "income" : "expense";
    const nextCategory = isTransfer
      ? TRANSFER_CATEGORY
      : category.trim() || (txType === "income" ? "รายรับอื่น" : "ทั่วไป");

    if (txType === "expense" && !isTransfer && !pending && normalizeRecipientKey(trimmedNote)) {
      rememberRecipientCategory(trimmedNote, nextCategory);
    }

    await onSave(transaction.id, {
      amount: Math.round(parsedAmount * 100) / 100,
      type: txType,
      category: nextCategory,
      note: trimmedNote,
      transaction_date: localDateTimeInputToIso(dateTimeInput),
      category_confirmed: isTransfer ? true : !pending,
      is_transfer: isTransfer,
    });
  }

  return (
    <Modal open={Boolean(transaction)} title="แก้รายการ" onClose={onClose}>
      {transaction && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <TypeSwitch
            value={mode}
            showTransfer
            disabled={saving || deleting}
            onChange={handleModeSwitch}
          />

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

          {mode === "transfer" ? (
            <div className="flex items-start gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-3 text-[13.5px] text-[var(--text-muted)]">
              <span
                className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: "var(--cat-transfer-bg)", color: "var(--cat-transfer-fg)" }}
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="leading-relaxed">
                <strong className="font-semibold text-[var(--text-ink)]">โอนระหว่างบัญชีตัวเอง</strong>{" "}
                ไม่นับในยอดรายจ่ายและงบ ระบบจะจำชื่อบัญชีนี้ให้ครั้งถัดไปอัตโนมัติ
              </p>
            </div>
          ) : (
            <div>
              <p className="label">
                หมวด
                {pending && <span className="ml-2 text-[var(--warn)]">{UNCATEGORIZED_LABEL}</span>}
              </p>
              <CategoryPicker
                type={mode}
                value={pending ? null : category}
                disabled={saving || deleting}
                onChange={(next) => {
                  setCategory(next);
                  setCategoryPicked(true);
                }}
              />
            </div>
          )}

          <div>
            <label htmlFor="detail-note" className="label">
              {mode === "income"
                ? "ได้จากใคร"
                : mode === "transfer"
                  ? "โอนไปบัญชีไหน"
                  : "จ่ายให้ใคร หรือค่าอะไร"}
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
