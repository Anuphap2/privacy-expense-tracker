import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeftRight, CalendarClock } from "lucide-react";
import {
  getCategoriesForType,
  TRANSFER_CATEGORY,
  type CreateTransactionInput,
  type EntryMode,
} from "../types";
import {
  isoToLocalDateTimeInput,
  localDateTimeInputToIso,
  parseAmountInput,
} from "../lib/format";
import { AmountInput, CategoryPicker, TypeSwitch } from "./FormParts";
import { Modal } from "./Modal";

interface QuickEntryModalProps {
  open: boolean;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (input: CreateTransactionInput) => Promise<boolean>;
}

export function QuickEntryModal({ open, submitting, onClose, onSubmit }: QuickEntryModalProps) {
  const [mode, setMode] = useState<EntryMode>("expense");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState("อาหาร");
  const [note, setNote] = useState("");
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode("expense");
    setAmountText("");
    setCategory("อาหาร");
    setNote("");
    setCustomDate(null);
    setError(null);
  }, [open]);

  function handleSwitchMode(nextMode: EntryMode) {
    setMode(nextMode);
    if (nextMode !== "transfer") {
      const nextCats = getCategoriesForType(nextMode);
      if (!nextCats.includes(category)) {
        setCategory(nextCats[0]);
      }
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsedAmount = parseAmountInput(amountText);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("ใส่ยอดเงินที่มากกว่า 0");
      return;
    }

    setError(null);
    const isTransfer = mode === "transfer";
    const txType = mode === "income" ? "income" : "expense";
    const saved = await onSubmit({
      amount: Math.round(parsedAmount * 100) / 100,
      type: txType,
      category: isTransfer ? TRANSFER_CATEGORY : category,
      note: note.trim() ? note.trim() : null,
      slip_hash: null,
      transaction_date: customDate ? localDateTimeInputToIso(customDate) : new Date().toISOString(),
      category_confirmed: true,
      is_transfer: isTransfer,
    });

    if (saved) onClose();
  }

  return (
    <Modal open={open} title="จดรายการ" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <TypeSwitch value={mode} showTransfer disabled={submitting} onChange={handleSwitchMode} />

        <div>
          <label htmlFor="quick-amount" className="label">
            กี่บาท
          </label>
          <AmountInput
            id="quick-amount"
            value={amountText}
            onChange={setAmountText}
            placeholder="0"
            autoFocus
            disabled={submitting}
            size="lg"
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
              จะไม่ถูกนับรวมในยอดรายจ่ายและงบ และระบบจะจำชื่อบัญชีปลายทางให้อัตโนมัติครั้งถัดไป
            </p>
          </div>
        ) : (
          <div>
            <p className="label">หมวด</p>
            <CategoryPicker type={mode} value={category} disabled={submitting} onChange={setCategory} />
          </div>
        )}

        <div>
          <label htmlFor="quick-note" className="label">
            {mode === "income"
              ? "ได้จากใคร (ไม่ใส่ก็ได้)"
              : mode === "transfer"
                ? "โอนไปบัญชีไหน (ไม่ใส่ก็ได้)"
                : "จ่ายให้ใคร หรือค่าอะไร (ไม่ใส่ก็ได้)"}
          </label>
          <input
            id="quick-note"
            type="text"
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={
              mode === "income"
                ? "เช่น เงินเดือน"
                : mode === "transfer"
                  ? "เช่น ออมทรัพย์ SCB หรือ TrueMoney"
                  : "เช่น ข้าวเที่ยง"
            }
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
            ตอนนี้ · เปลี่ยนวันเวลา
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
