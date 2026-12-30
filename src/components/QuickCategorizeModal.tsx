import { useEffect, useMemo, useState } from "react";
import { EXPENSE_CATEGORIES, type Transaction } from "../types";
import { normalizeRecipientKey, rememberRecipientCategory } from "../lib/categoryMemory";
import { formatNumber, formatTransactionDate, getDisplayName } from "../lib/format";
import { CategoryIconTile } from "./CategoryBadge";
import { DogMascot } from "./DogMascot";
import { Modal } from "./Modal";

interface QuickCategorizeModalProps {
  open: boolean;
  uncategorizedItems: Transaction[];
  onClose: () => void;
  onAssignCategory: (txIds: string[], category: string) => void;
}

export function QuickCategorizeModal({
  open,
  uncategorizedItems,
  onClose,
  onAssignCategory,
}: QuickCategorizeModalProps) {
  const [skippedIds, setSkippedIds] = useState<Set<string>>(new Set());
  const [rememberRecipient, setRememberRecipient] = useState(true);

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

  function handlePickCategory(category: string) {
    if (!current) return;
    if (rememberRecipient && recipientKey) {
      rememberRecipientCategory(current.note, category);
    }
    onAssignCategory(
      rememberRecipient && matchingSameRecipientIds.length > 1 ? matchingSameRecipientIds : [current.id],
      category
    );
  }

  function handleSkip() {
    if (!current) return;
    setSkippedIds((prev) => new Set(prev).add(current.id));
  }

  return (
    <Modal
      open={open}
      title={current ? `จัดหมวด เหลือ ${queue.length} รายการ` : "จัดหมวด"}
      onClose={onClose}
    >
      {!current ? (
        <div className="flex flex-col items-center gap-4 pt-2 text-center">
          <DogMascot mood="proud" size={84} />
          <p className="text-[17px] font-semibold">
            {skippedIds.size > 0 ? `ดูครบแล้ว ข้ามไว้ ${skippedIds.size} รายการ` : "จัดหมวดครบแล้ว"}
          </p>
          <button type="button" onClick={onClose} className="btn btn-primary w-full">
            เสร็จแล้ว
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[17px] font-semibold break-words">
                {getDisplayName(current.note, "ไม่มีชื่อผู้รับ")}
              </p>
              <p className="text-[13px] text-[var(--text-muted)]">
                {formatTransactionDate(current.transaction_date)}
              </p>
            </div>
            <p className="shrink-0 text-[22px] leading-tight font-semibold">-{formatNumber(current.amount)}</p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {EXPENSE_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => handlePickCategory(category)}
                className="flex min-h-15 items-center gap-3 rounded-xl bg-[var(--bg-subtle)] px-3 text-left text-[15px] font-medium transition-colors hover:bg-[var(--border-hairline)] active:bg-[var(--accent-tint)]"
              >
                <CategoryIconTile category={category} size="sm" />
                {category}
              </button>
            ))}
          </div>

          {recipientKey && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
              <input
                type="checkbox"
                checked={rememberRecipient}
                onChange={(event) => setRememberRecipient(event.target.checked)}
                className="h-5 w-5 shrink-0 accent-[var(--accent)]"
              />
              <span>
                ครั้งหน้าชื่อนี้ใช้หมวดเดิม
                {matchingSameRecipientIds.length > 1 &&
                  ` และจัดให้ทั้ง ${matchingSameRecipientIds.length} รายการที่ชื่อเดียวกัน`}
              </span>
            </label>
          )}

          <button type="button" onClick={handleSkip} className="btn btn-quiet w-full">
            ข้ามรายการนี้
          </button>
        </div>
      )}
    </Modal>
  );
}
