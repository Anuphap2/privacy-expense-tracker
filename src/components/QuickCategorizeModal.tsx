import { useEffect, useMemo, useState } from "react";
import { SkipForward } from "lucide-react";
import { EXPENSE_CATEGORIES, type Transaction } from "../types";
import { normalizeRecipientKey, rememberRecipientCategory } from "../lib/categoryMemory";
import { formatBaht, formatTransactionDate } from "../lib/format";
import { CategoryIconTile } from "./CategoryBadge";
import { Modal } from "./Modal";

interface QuickCategorizeModalProps {
  open: boolean;
  uncategorizedItems: Transaction[];
  onClose: () => void;
  onAssignCategory: (txIds: string[], category: string) => Promise<void>;
}

const ASSIGNABLE_CATEGORIES = EXPENSE_CATEGORIES.filter((c) => c !== "ทั่วไป");

export function QuickCategorizeModal({
  open,
  uncategorizedItems,
  onClose,
  onAssignCategory,
}: QuickCategorizeModalProps) {
  const [skippedIds, setSkippedIds] = useState<Set<string>>(new Set());
  const [rememberRecipient, setRememberRecipient] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setSkippedIds(new Set());
      setRememberRecipient(true);
    }
  }, [open]);

  const queue = useMemo(
    () => uncategorizedItems.filter((tx) => !skippedIds.has(tx.id)),
    [uncategorizedItems, skippedIds]
  );

  const current = queue[0] ?? null;
  const recipientKey = useMemo(
    () => (current ? normalizeRecipientKey(current.note) : null),
    [current]
  );

  const matchingSameRecipientIds = useMemo(() => {
    if (!current || !recipientKey) return [];
    return uncategorizedItems
      .filter((tx) => normalizeRecipientKey(tx.note) === recipientKey)
      .map((tx) => tx.id);
  }, [current, recipientKey, uncategorizedItems]);

  async function handlePickCategory(category: string) {
    if (!current || saving) return;
    setSaving(true);
    try {
      if (rememberRecipient && recipientKey) {
        rememberRecipientCategory(current.note, category);
      }
      const targetIds =
        rememberRecipient && matchingSameRecipientIds.length > 1
          ? matchingSameRecipientIds
          : [current.id];
      await onAssignCategory(targetIds, category);
    } finally {
      setSaving(false);
    }
  }

  function handleSkip() {
    if (!current) return;
    setSkippedIds((prev) => new Set(prev).add(current.id));
  }

  return (
    <Modal
      open={open}
      title={current ? `จัดหมวดด่วน (เหลือ ${queue.length} รายการ)` : "จัดหมวดครบแล้ว"}
      onClose={onClose}
    >
      {!current ? (
        <div className="space-y-4 py-4 text-center">
          <p className="text-sm font-semibold text-[var(--text-ink)]">
            จัดหมวดหมู่เรียบร้อยหมดแล้ว!
          </p>
          <button
            type="button"
            onClick={onClose}
            className="h-12 w-full rounded-xl bg-[var(--accent)] text-sm font-bold text-[#FFFFFF] hover:bg-[var(--accent-hover)]"
          >
            กลับหน้าหลัก
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-[var(--text-ink)]">
                  {current.note || "ไม่มีรายละเอียด"}
                </p>
                <p className="tabular-nums mt-1 text-xs text-[var(--text-muted)]">
                  {formatTransactionDate(current.transaction_date)}
                </p>
              </div>
              <span className="tabular-nums shrink-0 text-base font-extrabold text-[var(--text-ink)]">
                -{formatBaht(current.amount)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {ASSIGNABLE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                disabled={saving}
                onClick={() => void handlePickCategory(cat)}
                className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-left text-sm font-semibold text-[var(--text-ink)] transition-colors hover:border-[var(--accent-text)] hover:bg-[var(--accent-tint)] disabled:opacity-50"
              >
                <CategoryIconTile category={cat} size="sm" />
                <span className="truncate">{cat}</span>
              </button>
            ))}
          </div>

          {recipientKey && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs text-[var(--text-ink)]">
              <input
                type="checkbox"
                checked={rememberRecipient}
                onChange={(e) => setRememberRecipient(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-[var(--accent)]"
              />
              <span>
                จำหมวดนี้ให้ "{recipientKey}" ครั้งถัดไป
                {matchingSameRecipientIds.length > 1
                  ? ` (จัดทีเดียว ${matchingSameRecipientIds.length} รายการที่ชื่อเดียวกัน)`
                  : ""}
              </span>
            </label>
          )}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={handleSkip}
              className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
              ข้ามรายการนี้
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
            >
              ไว้ทีหลัง
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
