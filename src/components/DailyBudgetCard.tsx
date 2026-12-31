import { useEffect, useState, type FormEvent } from "react";
import { EXPENSE_CATEGORIES, type BudgetSettingsUpdate, type DailyBudgetSnapshot } from "../types";
import { formatBahtShort, formatNumberInputFromValue, parseAmountInput } from "../lib/format";
import { getNativeApp } from "../lib/nativeApp";
import { CategoryIconTile } from "./CategoryBadge";
import { AmountInput } from "./FormParts";
import { Modal } from "./Modal";

interface BudgetSheetProps {
  open: boolean;
  snapshot: DailyBudgetSnapshot | null;
  saving: boolean;
  onClose: () => void;
  /** Resolves to false when saving failed, so the sheet stays open with the typed value. */
  onSaveBudget: (update: BudgetSettingsUpdate) => Promise<boolean>;
}

type BudgetTab = "daily" | "monthly" | "category";

const DAILY_PRESETS = [200, 300, 500, 1000];
const MONTHLY_PRESETS = [10000, 15000, 20000, 30000];

export function BudgetSheet({ open, snapshot, saving, onClose, onSaveBudget }: BudgetSheetProps) {
  const [tab, setTab] = useState<BudgetTab>("daily");
  const [dailyDraft, setDailyDraft] = useState("");
  const [monthlyDraft, setMonthlyDraft] = useState("");
  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, string>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dailyBudget = snapshot?.daily_budget ?? null;
  const monthlyBudget = snapshot?.monthly_budget ?? null;
  const categoryBudgets = snapshot?.category_budgets ?? {};

  useEffect(() => {
    if (!open) return;
    setDailyDraft(dailyBudget !== null ? formatNumberInputFromValue(dailyBudget) : "");
    setMonthlyDraft(monthlyBudget !== null ? formatNumberInputFromValue(monthlyBudget) : "");
    const nextCats: Record<string, string> = {};
    for (const cat of EXPENSE_CATEGORIES) {
      const cap = categoryBudgets[cat];
      nextCats[cat] = cap && cap > 0 ? formatNumberInputFromValue(cap) : "";
    }
    setCategoryDrafts(nextCats);
    setConfirmClear(false);
    setError(null);
  }, [open, dailyBudget, monthlyBudget, categoryBudgets]);

  async function save(update: BudgetSettingsUpdate) {
    if (await onSaveBudget(update)) onClose();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (tab === "daily") {
      const parsed = parseAmountInput(dailyDraft);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10_000_000) {
        setError("ใส่งบต่อวันที่มากกว่า 0 บาท");
        return;
      }
      await save({ daily_budget: Math.round(parsed * 100) / 100 });
      return;
    }

    if (tab === "monthly") {
      const parsed = parseAmountInput(monthlyDraft);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100_000_000) {
        setError("ใส่งบรายเดือนที่มากกว่า 0 บาท");
        return;
      }
      await save({ monthly_budget: Math.round(parsed * 100) / 100 });
      return;
    }

    const nextCaps: Record<string, number> = {};
    for (const cat of EXPENSE_CATEGORIES) {
      const raw = (categoryDrafts[cat] ?? "").trim();
      if (!raw) continue;
      const parsed = parseAmountInput(raw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100_000_000) {
        setError(`งบหมวด "${cat}" ไม่ถูกต้อง`);
        return;
      }
      if (parsed > 0) {
        nextCaps[cat] = Math.round(parsed * 100) / 100;
      }
    }
    await save({ category_budgets: nextCaps });
  }

  const parsedDaily = parseAmountInput(dailyDraft);
  const monthlyEstimate =
    Number.isFinite(parsedDaily) && parsedDaily > 0 && parsedDaily <= 10_000_000
      ? Math.round(parsedDaily * 30)
      : null;

  const parsedMonthly = parseAmountInput(monthlyDraft);
  const daysRemaining = snapshot?.days_remaining_in_month ?? 1;
  const monthExpense = snapshot?.month_expense ?? 0;
  const previewSafeDaily =
    Number.isFinite(parsedMonthly) && parsedMonthly > 0 && parsedMonthly <= 100_000_000
      ? Math.max(0, Math.round((parsedMonthly - monthExpense) / daysRemaining))
      : null;

  const activeHasValue =
    tab === "daily"
      ? dailyBudget !== null
      : tab === "monthly"
        ? monthlyBudget !== null
        : Object.keys(categoryBudgets).length > 0;

  return (
    <Modal open={open} title="ตั้งงบประมาณ" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="seg" role="tablist" aria-label="ประเภทงบประมาณ">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "daily"}
            aria-pressed={tab === "daily"}
            onClick={() => {
              setTab("daily");
              setConfirmClear(false);
              setError(null);
            }}
          >
            รายวัน
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "monthly"}
            aria-pressed={tab === "monthly"}
            onClick={() => {
              setTab("monthly");
              setConfirmClear(false);
              setError(null);
            }}
          >
            รายเดือน
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "category"}
            aria-pressed={tab === "category"}
            onClick={() => {
              setTab("category");
              setConfirmClear(false);
              setError(null);
            }}
          >
            รายหมวด
          </button>
        </div>

        {tab === "daily" && (
          <>
            <p className="text-[14px] text-[var(--text-muted)]">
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
                value={dailyDraft}
                onChange={setDailyDraft}
                placeholder="500"
                autoFocus
                disabled={saving}
              />
              {monthlyEstimate !== null && (
                <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
                  ประมาณ{" "}
                  <strong className="font-semibold text-[var(--text-ink)]">
                    {formatBahtShort(monthlyEstimate)}
                  </strong>{" "}
                  / เดือน (30 วัน)
                </p>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2" role="group" aria-label="งบต่อวันที่ใช้บ่อย">
              {DAILY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={parsedDaily === preset}
                  onClick={() => setDailyDraft(formatNumberInputFromValue(preset))}
                  className="chip justify-center px-0"
                >
                  {formatBahtShort(preset)}
                </button>
              ))}
            </div>
          </>
        )}

        {tab === "monthly" && (
          <>
            <p className="text-[14px] text-[var(--text-muted)]">
              ช่วยคำนวณ <strong className="font-semibold text-[var(--text-ink)]">Safe-to-Spend</strong>{" "}
              ว่าวันที่เหลือของเดือนนี้ควรใช้เฉลี่ยไม่เกินวันละเท่าไร
            </p>
            <div>
              <label htmlFor="monthly-budget" className="label">
                เดือนละกี่บาท
              </label>
              <AmountInput
                id="monthly-budget"
                value={monthlyDraft}
                onChange={setMonthlyDraft}
                placeholder="15,000"
                autoFocus
                disabled={saving}
              />
              {previewSafeDaily !== null && (
                <p className="mt-2 rounded-xl bg-[var(--accent-tint)] px-3 py-2 text-[13px] text-[var(--accent-ink)]">
                  อีก {daysRemaining} วันของเดือนนี้ ใช้ได้เฉลี่ย{" "}
                  <strong className="font-bold">{formatBahtShort(previewSafeDaily)} / วัน</strong>
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="งบรายเดือนที่ใช้บ่อย">
              {MONTHLY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={parsedMonthly === preset}
                  onClick={() => setMonthlyDraft(formatNumberInputFromValue(preset))}
                  className="chip justify-center px-2"
                >
                  {formatBahtShort(preset)}
                </button>
              ))}
            </div>
          </>
        )}

        {tab === "category" && (
          <div className="space-y-3">
            <p className="text-[14px] text-[var(--text-muted)]">
              ตั้งเพดานรายเดือนเฉพาะหมวดที่อยากคุม (เว้นว่างไว้ = ไม่จำกัด)
            </p>
            <div className="space-y-2.5">
              {EXPENSE_CATEGORIES.map((cat) => (
                <div key={cat} className="flex items-center gap-3">
                  <CategoryIconTile category={cat} size="sm" />
                  <label htmlFor={`cat-budget-${cat}`} className="w-20 shrink-0 text-[14.5px] font-medium">
                    {cat}
                  </label>
                  <div className="relative flex-1">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[14px] font-semibold text-[var(--text-muted)]"
                    >
                      ฿
                    </span>
                    <input
                      id={`cat-budget-${cat}`}
                      type="text"
                      inputMode="decimal"
                      disabled={saving}
                      value={categoryDrafts[cat] ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^\d.,]/g, "");
                        setCategoryDrafts((prev) => ({ ...prev, [cat]: raw }));
                      }}
                      placeholder="ไม่จำกัด"
                      className="field"
                      style={{ height: 42, paddingLeft: 28, fontSize: 15 }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        <button type="submit" disabled={saving} className="btn btn-primary w-full">
          {saving ? "กำลังบันทึก" : "บันทึกงบ"}
        </button>

        {activeHasValue &&
          (!confirmClear ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmClear(true)}
              className="btn btn-danger-text w-full"
            >
              {tab === "daily"
                ? "เลิกตั้งงบต่อวัน"
                : tab === "monthly"
                  ? "เลิกตั้งงบรายเดือน"
                  : "ล้างงบทุกหมวด"}
            </button>
          ) : (
            <div role="group" aria-label="ยืนยันการเลิกตั้งงบ" className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmClear(false)}
                className="btn btn-quiet"
              >
                เก็บไว้ก่อน
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (tab === "daily") void save({ daily_budget: null });
                  else if (tab === "monthly") void save({ monthly_budget: null });
                  else void save({ category_budgets: {} });
                }}
                className="btn btn-danger"
              >
                ยืนยันล้างงบ
              </button>
            </div>
          ))}
      </form>
    </Modal>
  );
}
