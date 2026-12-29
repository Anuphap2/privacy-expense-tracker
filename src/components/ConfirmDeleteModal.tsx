import type { Transaction } from "../types";
import { formatBaht, formatTransactionDate } from "../lib/format";
import { Modal } from "./Modal";

interface ConfirmDeleteModalProps {
  transaction: Transaction | null;
  deleting: boolean;
  onClose: () => void;
  onConfirm: (id: string) => Promise<void>;
}

export function ConfirmDeleteModal({
  transaction,
  deleting,
  onClose,
  onConfirm,
}: ConfirmDeleteModalProps) {
  return (
    <Modal open={Boolean(transaction)} title="ลบรายการนี้?" onClose={onClose}>
      {transaction && (
        <div className="space-y-4">
          <div className="rounded-lg bg-[#F6F6F3] p-3.5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#181816]">
                {transaction.note || transaction.category}
              </span>
              <span
                className={`font-mono font-semibold ${
                  transaction.type === "income" ? "text-[#15803D]" : "text-[#B91C1C]"
                }`}
              >
                {transaction.type === "income" ? "+" : "-"}
                {formatBaht(transaction.amount)}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-[#66655E]">
              {transaction.category} / {formatTransactionDate(transaction.transaction_date)}
            </p>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={deleting}
              className="h-11 rounded-lg border border-[#E4E4DE] bg-[#FFFFFF] px-4 text-sm font-medium text-[#181816] hover:bg-[#F6F6F3]"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={() => onConfirm(transaction.id)}
              disabled={deleting}
              className="h-11 rounded-lg bg-[#B91C1C] px-5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#991B1B] disabled:opacity-60"
            >
              {deleting ? "กำลังลบ..." : "ลบรายการ"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
