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
      setError("กรุณากรอกยอดเงินที่มากกว่า 0");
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
    <Modal open={Boolean(transaction)} title="แก้ไขรายการธุรกรรม" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setType("expense")}
            aria-pressed={type === "expense"}
            className={`h-11 rounded-sm border text-sm font-semibold ${
              type === "expense"
                ? "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
                : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F]"
            }`}
          >
            รายจ่าย
          </button>
          <button
            type="button"
            onClick={() => setType("income")}
            aria-pressed={type === "income"}
            className={`h-11 rounded-sm border text-sm font-semibold ${
              type === "income"
                ? "border-[#15803D] bg-[#F0FDF4] text-[#166534]"
                : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F]"
            }`}
          >
            รายรับ
          </button>
        </div>

        <div>
          <label htmlFor="edit-amount" className="mb-1 block text-xs font-semibold text-[#57564F]">
            ยอดเงิน (บาท)
          </label>
          <input
            id="edit-amount"
            type="text"
            inputMode="decimal"
            required
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            className="h-11 w-full rounded-sm border border-[#D8D8D2] px-3 font-mono text-base font-semibold text-[#141413] focus:border-[#166534] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="edit-date" className="mb-1 block text-xs font-semibold text-[#57564F]">
            วันและเวลา (เวลาไทย)
          </label>
          <input
            id="edit-date"
            type="datetime-local"
            required
            value={dateTimeInput}
            onChange={(e) => setDateTimeInput(e.target.value)}
            className="h-11 w-full rounded-sm border border-[#D8D8D2] px-3 font-mono text-sm text-[#141413] focus:border-[#166534] focus:outline-none"
          />
        </div>

        <div>
          <span className="mb-1 block text-xs font-semibold text-[#57564F]">หมวดหมู่</span>
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                aria-pressed={category === cat}
                className={`h-10 rounded-sm border px-2.5 text-xs font-medium ${
                  category === cat
                    ? "border-[#141413] bg-[#141413] text-[#FFFFFF]"
                    : "border-[#D8D8D2] bg-[#FFFFFF] text-[#141413]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="edit-note" className="mb-1 block text-xs font-semibold text-[#57564F]">
            บันทึกเพิ่มเติม
          </label>
          <input
            id="edit-note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="h-11 w-full rounded-sm border border-[#D8D8D2] px-3 text-sm text-[#141413] focus:border-[#166534] focus:outline-none"
          />
        </div>

        {error && (
          <p role="alert" className="border border-[#B91C1C] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-11 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-4 text-sm font-medium text-[#141413] hover:bg-[#EFEFEA]"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-11 rounded-sm bg-[#166534] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#14532D] disabled:opacity-60"
          >
            {saving ? "กำลังบันทึก..." : "บันทึกการแก้ไข"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
