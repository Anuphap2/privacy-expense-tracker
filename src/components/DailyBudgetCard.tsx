import { useEffect, useState, type FormEvent } from "react";
import { formatBahtShort } from "../lib/format";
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(dailyBudget !== null ? String(dailyBudget) : "");
    setError(null);
  }, [open, dailyBudget]);

  async function save(next: number | null) {
    if (await onSaveBudget(next)) onClose();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = Number.parseFloat(draft.replace(/,/g, "").trim());
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10_000_000) {
      setError("ใส่งบที่มากกว่า 0 บาท");
      return;
    }
    setError(null);
    await save(Math.round(parsed * 100) / 100);
  }

  return (
    <Modal open={open} title="งบต่อวัน" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-[15px] text-[var(--text-muted)]">
          หน้าแรกและวิดเจ็ตบนมือถือจะบอกว่าวันนี้ใช้ได้อีกเท่าไร
        </p>
        <div>
          <label htmlFor="daily-budget" className="label">
            วันละกี่บาท
          </label>
          <input
            id="daily-budget"
            type="text"
            inputMode="decimal"
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="500"
            disabled={saving}
            className="field"
            style={{ height: 60, fontSize: 28, fontWeight: 700 }}
          />
        </div>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="งบที่ใช้บ่อย">
          {PRESET_BUDGETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={draft === String(preset)}
              onClick={() => setDraft(String(preset))}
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
        {dailyBudget !== null && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save(null)}
            className="btn btn-danger-text w-full"
          >
            เลิกตั้งงบ
          </button>
        )}
      </form>
    </Modal>
  );
}
