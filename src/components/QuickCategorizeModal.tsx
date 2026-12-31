import { useEffect, useMemo, useState } from "react";
import { Pencil, Undo2 } from "lucide-react";
import { EXPENSE_CATEGORIES, TRANSFER_CATEGORY, type Transaction } from "../types";
import { normalizeRecipientKey, rememberRecipientCategory } from "../lib/categoryMemory";
import { formatCount, formatNumber, formatTransactionDate, getDisplayName } from "../lib/format";
import { CategoryIconTile } from "./CategoryBadge";
import { DogMascot } from "./DogMascot";
import { Modal } from "./Modal";

export interface UndoAssignmentBatch {
  items: Array<{ id: string; previousCategory: string; previousConfirmed: number; previousTransfer: number }>;
  assignedCategory: string;
  label: string;
}

interface QuickCategorizeModalProps {
  open: boolean;
  uncategorizedItems: Transaction[];
  onClose: () => void;
  onAssignCategory: (txIds: string[], category: string, isTransfer?: boolean) => void;
  onUndoAssignment?: (batch: UndoAssignmentBatch) => void;
  onEditTransaction?: (tx: Transaction) => void;
}

export function QuickCategorizeModal({
  open,
  uncategorizedItems,
  onClose,
  onAssignCategory,
  onUndoAssignment,
  onEditTransaction,
}: QuickCategorizeModalProps) {
  const [skippedIds, setSkippedIds] = useState<Set<string>>(new Set());
  const [rememberRecipient, setRememberRecipient] = useState(true);
  const [lastBatch, setLastBatch] = useState<UndoAssignmentBatch | null>(null);

  useEffect(() => {
    if (open) {
      setSkippedIds(new Set());
      setRememberRecipient(true);
      setLastBatch(null);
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

  const matchingSameRecipientItems = useMemo(() => {
    if (!current || !recipientKey) return [];
    return uncategorizedItems.filter((tx) => normalizeRecipientKey(tx.note) === recipientKey);
  }, [current, recipientKey, uncategorizedItems]);

  function handlePickCategory(category: string, isTransfer = false) {
    if (!current) return;
    if (rememberRecipient && recipientKey && !isTransfer) {
      rememberRecipientCategory(current.note, category);
    }
    const targetItems =
      rememberRecipient && matchingSameRecipientItems.length > 1
        ? matchingSameRecipientItems
        : [current];

    setLastBatch({
      items: targetItems.map((tx) => ({
        id: tx.id,
        previousCategory: tx.category,
        previousConfirmed: tx.category_confirmed ?? 0,
        previousTransfer: tx.is_transfer ?? 0,
      })),
      assignedCategory: category,
      label: getDisplayName(current.note, "รายการก่อนหน้า"),
    });

    onAssignCategory(
      targetItems.map((tx) => tx.id),
      category,
      isTransfer
    );
  }

  function handleUndo() {
    if (!lastBatch || !onUndoAssignment) return;
    const batch = lastBatch;
    setLastBatch(null);
    onUndoAssignment(batch);
  }

  function handleSkip() {
    if (!current) return;
    setSkippedIds((prev) => new Set(prev).add(current.id));
  }

  return (
    <Modal
      open={open}
      title={current ? `จัดหมวด · เหลือ ${formatCount(queue.length)} รายการ` : "จัดหมวด"}
      onClose={onClose}
    >
      {lastBatch && onUndoAssignment && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[13px]">
          <span className="min-w-0 truncate text-[var(--text-muted)]">
            จัด <strong className="font-semibold text-[var(--text-ink)]">{lastBatch.label}</strong> เป็น{" "}
            {lastBatch.assignedCategory}
            {lastBatch.items.length > 1 && ` (${formatCount(lastBatch.items.length)} รายการ)`}
          </span>
          <button
            type="button"
            onClick={handleUndo}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl bg-[var(--bg-card)] px-2.5 font-semibold text-[var(--accent-text)]"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            ย้อนกลับ
          </button>
        </div>
      )}

      {!current ? (
        <div className="flex flex-col items-center gap-4 pt-2 text-center">
          <DogMascot mood="proud" size={84} />
          <p className="text-[17px] font-bold">
            {skippedIds.size > 0
              ? `ดูครบแล้ว · ข้ามไว้ ${formatCount(skippedIds.size)} รายการ`
              : "จัดหมวดครบแล้ว"}
          </p>
          <button type="button" onClick={onClose} className="btn btn-primary w-full">
            เสร็จแล้ว
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-3.5">
            <div className="min-w-0">
              <p className="text-[16px] font-bold break-words">
                {getDisplayName(current.note, "ไม่มีชื่อผู้รับ")}
              </p>
              <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                {formatTransactionDate(current.transaction_date)}
              </p>
            </div>
            <p className="shrink-0 text-[22px] leading-tight font-extrabold tracking-tight">
              -{formatNumber(current.amount)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {EXPENSE_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => handlePickCategory(category)}
                className="flex min-h-14 items-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-left text-[15px] font-semibold transition-transform active:scale-[0.97] active:bg-[var(--accent-tint)]"
              >
                <CategoryIconTile category={category} size="sm" />
                {category}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => handlePickCategory(TRANSFER_CATEGORY, true)}
            className="flex min-h-13 w-full items-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-3 text-left text-[14.5px] font-semibold text-[var(--text-ink)] transition-transform active:scale-[0.98]"
          >
            <CategoryIconTile category={TRANSFER_CATEGORY} size="sm" />
            <span className="min-w-0 flex-1">
              โอนเองระหว่างบัญชี
              <span className="block text-[12px] font-normal text-[var(--text-muted)]">
                ไม่นับรวมในรายจ่ายและงบ
              </span>
            </span>
          </button>

          {recipientKey && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14.5px]">
              <input
                type="checkbox"
                checked={rememberRecipient}
                onChange={(event) => setRememberRecipient(event.target.checked)}
                className="h-5 w-5 shrink-0 accent-[var(--accent)]"
              />
              <span>
                จำไว้จัดหมวดอัตโนมัติครั้งถัดไป
                {matchingSameRecipientItems.length > 1 &&
                  ` (รวมอีก ${formatCount(matchingSameRecipientItems.length - 1)} รายการ)`}
              </span>
            </label>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={handleSkip} className="btn btn-quiet">
              ข้ามรายการนี้
            </button>
            {onEditTransaction ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditTransaction(current);
                }}
                className="btn btn-surface"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                แก้รายการนี้
              </button>
            ) : (
              <button type="button" onClick={onClose} className="btn btn-surface">
                ปิด
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
