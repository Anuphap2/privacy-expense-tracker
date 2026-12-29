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
    <Modal open={Boolean(transaction)} title="ยืนยันการลบรายการ" onClose={onClose}>
      {transaction && (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[#141413]">
            ต้องการลบรายการนี้ออกจากฐานข้อมูลใช่หรือไม่? การลบไม่สามารถย้อนกลับได้
          </p>

          <div className="border border-[#D8D8D2] bg-[#F7F7F5] p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#141413]">{transaction.category}</span>
              <span
                className={`font-mono font-semibold ${
                  transaction.type === "income" ? "text-[#15803D]" : "text-[#B91C1C]"
                }`}
              >
                {transaction.type === "income" ? "+" : "-"}
                {formatBaht(transaction.amount)}
              </span>
            </div>
            {transaction.note && <p className="mt-1 text-xs text-[#57564F]">{transaction.note}</p>}
            <p className="mt-1 font-mono text-xs text-[#57564F]">
              {formatTransactionDate(transaction.transaction_date)}
            </p>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={deleting}
              className="h-11 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-4 text-sm font-medium text-[#141413] hover:bg-[#EFEFEA]"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={() => onConfirm(transaction.id)}
              disabled={deleting}
              className="h-11 rounded-sm bg-[#B91C1C] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#991B1B] disabled:opacity-60"
            >
              {deleting ? "กำลังลบ..." : "ลบรายการ"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
