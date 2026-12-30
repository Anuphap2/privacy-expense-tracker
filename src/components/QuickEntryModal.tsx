import { useEffect, useState, type FormEvent } from "react";
import { CalendarClock } from "lucide-react";
import { getCategoriesForType, type CreateTransactionInput, type TransactionType } from "../types";
import { isoToLocalDateTimeInput, localDateTimeInputToIso } from "../lib/format";
import { CategoryPicker, TypeSwitch } from "./FormParts";
import { Modal } from "./Modal";

interface QuickEntryModalProps {
  open: boolean;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (input: CreateTransactionInput) => Promise<boolean>;
}

export function QuickEntryModal({ open, submitting, onClose, onSubmit }: QuickEntryModalProps) {
  const [type, setType] = useState<TransactionType>("expense");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState<string>("อาหาร");
  const [note, setNote] = useState("");
  /** null means "right now", read at the moment of saving */
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType("expense");
    setAmountText("");
    setCategory("อาหาร");
    setNote("");
    setCustomDate(null);
    setError(null);
  }, [open]);

  function handleSwitchType(nextType: TransactionType) {
    setType(nextType);
    const nextCategories = getCategoriesForType(nextType);
    if (!nextCategories.includes(category)) {
      setCategory(nextCategories[0]);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const amount = Number.parseFloat(amountText.replace(/,/g, "").trim());
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setError(null);
    const saved = await onSubmit({
      amount: Math.round(amount * 100) / 100,
      type,
      category,
      note: note.trim() || null,
      slip_hash: null,
      transaction_date: customDate ? localDateTimeInputToIso(customDate) : new Date().toISOString(),
      category_confirmed: true,
    });
    if (saved) onClose();
  }

  return (
    <Modal open={open} title="จดรายการ" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <TypeSwitch value={type} onChange={handleSwitchType} />

        <div>
          <label htmlFor="quick-amount" className="label">
            กี่บาท
          </label>
          <input
            id="quick-amount"
            type="text"
            inputMode="decimal"
            autoFocus
            autoComplete="off"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            placeholder="0"
            disabled={submitting}
            className="field"
            style={{ height: 68, fontSize: 36, fontWeight: 700 }}
          />
        </div>

        <div>
          <p className="label">หมวด</p>
          <CategoryPicker type={type} value={category} disabled={submitting} onChange={setCategory} />
        </div>

        <div>
          <label htmlFor="quick-note" className="label">
            {type === "income" ? "ได้จากใคร (ไม่ใส่ก็ได้)" : "จ่ายให้ใคร หรือค่าอะไร (ไม่ใส่ก็ได้)"}
          </label>
          <input
            id="quick-note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={type === "income" ? "เช่น เงินเดือน" : "เช่น ข้าวเที่ยง"}
            disabled={submitting}
            className="field"
          />
        </div>

        {customDate === null ? (
          <button
            type="button"
            onClick={() => setCustomDate(isoToLocalDateTimeInput(new Date().toISOString()))}
            className="btn btn-text -ml-2"
          >
            <CalendarClock className="h-[18px] w-[18px]" aria-hidden="true" />
            ตอนนี้ เปลี่ยนวันเวลา
          </button>
        ) : (
          <div>
            <label htmlFor="quick-date" className="label">
              วันและเวลา
            </label>
            <input
              id="quick-date"
              type="datetime-local"
              value={customDate}
              onChange={(event) => setCustomDate(event.target.value)}
              disabled={submitting}
              className="field"
            />
          </div>
        )}

        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        <button type="submit" disabled={submitting} className="btn btn-primary w-full">
          {submitting ? "กำลังบันทึก" : "บันทึก"}
        </button>
      </form>
    </Modal>
  );
}
