import { useEffect, useState, type FormEvent } from "react";
import { formatBahtShort, formatNumberInputFromValue, parseAmountInput } from "../lib/format";
import { getNativeApp } from "../lib/nativeApp";
import { AmountInput } from "./FormParts";
import { Modal } from "./Modal";

interface BudgetSheetProps {
  open: boolean;
  dailyBudget: number | null;
  saving: boolean;
  onClose: () => void;
  /** Resolves to false when saving failed, so the sheet stays open with the typed value. */
  onSaveBudget: (dailyBudget: number | null) => Promise<boolean>;
}

const PRESET_BUDGETS = [200, 300, 500, 1000];

export function BudgetSheet({ open, dailyBudget, saving, onClose, onSaveBudget }: BudgetSheetProps) {
  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(dailyBudget !== null ? formatNumberInputFromValue(dailyBudget) : "");
    setConfirmClear(false);
    setError(null);
  }, [open, dailyBudget]);

  async function save(next: number | null) {
    if (await onSaveBudget(next)) onClose();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseAmountInput(draft);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10_000_000) {
      setError("ใส่งบที่มากกว่า 0 บาท");
      return;
    }
    setError(null);
    await save(Math.round(parsed * 100) / 100);
  }

  const parsedDraft = parseAmountInput(draft);
  const monthlyEstimate =
    Number.isFinite(parsedDraft) && parsedDraft > 0 && parsedDraft <= 10_000_000
      ? Math.round(parsedDraft * 30)
      : null;

  return (
    <Modal open={open} title="งบต่อวัน" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-[15px] text-[var(--text-muted)]">
          {getNativeApp()
            ? "หน้าแรกและวิดเจ็ตบนมือถือจะแสดงยอดที่เหลือใช้ได้ในวันนี้"
            : "หน้าแรกจะแสดงยอดที่เหลือใช้ได้ในวันนี้ให้ดูทันที"}
        </p>
        <div>
          <label htmlFor="daily-budget" className="label">
            วันละกี่บาท
          </label>
          <AmountInput
            id="daily-budget"
            value={draft}
            onChange={setDraft}
            placeholder="500"
            autoFocus
            disabled={saving}
          />
          {monthlyEstimate !== null && (
            <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
              ประมาณ <strong className="font-semibold text-[var(--text-ink)]">{formatBahtShort(monthlyEstimate)}</strong> / เดือน (30 วัน)
            </p>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="งบที่ใช้บ่อย">
          {PRESET_BUDGETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={parsedDraft === preset}
              onClick={() => setDraft(formatNumberInputFromValue(preset))}
              className="chip justify-center px-0"
            >
              {formatBahtShort(preset)}
            </button>
          ))}
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <button type="submit" disabled={saving} className="btn btn-primary w-full">
          {saving ? "กำลังบันทึก" : "บันทึกงบ"}
        </button>
        {dailyBudget !== null &&
          (!confirmClear ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmClear(true)}
              className="btn btn-danger-text w-full"
            >
              เลิกตั้งงบ
            </button>
          ) : (
            <div role="group" aria-label="ยืนยันการเลิกตั้งงบ" className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmClear(false)}
                className="btn btn-quiet"
              >
                เก็บงบไว้
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void save(null)}
                className="btn btn-danger"
              >
                ยืนยันเลิกตั้งงบ
              </button>
            </div>
          ))}
      </form>
    </Modal>
  );
}
