import { useMemo, useState } from "react";
import { Pencil, RefreshCw, Search, Trash2 } from "lucide-react";
import type { Transaction, TransactionType } from "../types";
import { formatBaht, formatTransactionDate } from "../lib/format";

interface TransactionTableProps {
  transactions: Transaction[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}

export function TransactionTable({
  transactions,
  loading,
  error,
  onRetry,
  onEdit,
  onDelete,
}: TransactionTableProps) {
  const [typeFilter, setTypeFilter] = useState<"all" | TransactionType>("all");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        tx.category.toLowerCase().includes(q) ||
        (tx.note ?? "").toLowerCase().includes(q) ||
        String(tx.amount).includes(q)
      );
    });
  }, [transactions, typeFilter, query]);

  return (
    <section aria-label="รายการเดือนนี้" className="border border-[#E4E4DE] bg-[#FFFFFF]">
      <div className="flex flex-col gap-3 border-b border-[#E4E4DE] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold text-[#181816]">รายการเดือนนี้</h2>
          {transactions.length > 0 && (
            <span className="font-mono text-xs text-[#66655E]">{filtered.length} รายการ</span>
          )}
        </div>

        {transactions.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#66655E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาชื่อหรือหมวด..."
                aria-label="ค้นหารายการ"
                className="h-10 w-full rounded-none border border-[#E4E4DE] bg-[#F6F6F3] pr-3 pl-9 text-sm text-[#181816] placeholder:text-[#8A8980] focus:border-[#166534] focus:bg-[#FFFFFF] focus:outline-none sm:w-48"
              />
            </div>

            <div className="grid grid-cols-3 border border-[#E4E4DE]" role="group" aria-label="กรองประเภท">
              {(
                [
                  { value: "all", label: "ทั้งหมด" },
                  { value: "expense", label: "จ่าย" },
                  { value: "income", label: "รับ" },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setTypeFilter(option.value)}
                  aria-pressed={typeFilter === option.value}
                  className={`h-10 px-3 text-xs font-semibold transition-colors ${
                    typeFilter === option.value
                      ? "bg-[#181816] text-[#FFFFFF]"
                      : "bg-[#FFFFFF] text-[#66655E] hover:bg-[#F6F6F3] hover:text-[#181816]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="divide-y divide-[#EFEFEB] px-4" role="status" aria-label="กำลังโหลดรายการ">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex items-center justify-between py-4">
              <div className="space-y-2">
                <div className="h-4 w-40 animate-pulse bg-[#EFEFEB]" />
                <div className="h-3 w-24 animate-pulse bg-[#F6F6F3]" />
              </div>
              <div className="h-4 w-20 animate-pulse bg-[#EFEFEB]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 px-4 py-12 text-center" role="alert">
          <p className="text-sm font-medium text-[#991B1B]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-11 items-center gap-2 border border-[#E4E4DE] bg-[#FFFFFF] px-4 text-sm font-medium text-[#181816] hover:bg-[#F6F6F3]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ลองใหม่
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-4 py-14 text-center">
          <p className="text-sm font-medium text-[#181816]">
            {transactions.length === 0 ? "ยังไม่มีรายการในเดือนนี้" : "ไม่พบรายการที่ค้นหา"}
          </p>
          <p className="mt-1 text-xs text-[#66655E]">
            {transactions.length === 0
              ? 'กดปุ่ม "เพิ่มสลิป" ด้านบน หรือกด Ctrl+V วางรูปสลิปได้เลย'
              : "ลองล้างคำค้นหาหรือเลือกดูทั้งหมด"}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile crisp list (zero horizontal overflow) */}
          <ul className="divide-y divide-[#EFEFEB] md:hidden">
            {filtered.map((tx) => (
              <li key={tx.id} className="flex items-center justify-between gap-2 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => onEdit(tx)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-semibold text-[#181816]">
                    {tx.note || tx.category}
                  </p>
                  <p className="mt-0.5 text-xs text-[#66655E]">
                    <span>{tx.category}</span>
                    <span className="mx-1.5 text-[#C9C9C0]">/</span>
                    <span className="font-mono">{formatTransactionDate(tx.transaction_date)}</span>
                  </p>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <span
                    className={`font-mono text-sm font-semibold ${
                      tx.type === "income" ? "text-[#15803D]" : "text-[#B91C1C]"
                    }`}
                  >
                    {tx.type === "income" ? "+" : "-"}
                    {formatBaht(tx.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDelete(tx)}
                    aria-label={`ลบ ${tx.note || tx.category}`}
                    className="flex h-11 w-11 items-center justify-center text-[#8A8980] hover:bg-[#FDF2F2] hover:text-[#991B1B]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop sharp rounded-none ledger table */}
          <div className="hidden md:block">
            <table className="w-full border-collapse rounded-none text-left text-sm">
              <thead>
                <tr className="border-b border-[#E4E4DE] bg-[#FAFAF8] text-xs font-medium text-[#66655E]">
                  <th scope="col" className="px-4 py-2.5">
                    วัน-เวลา
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    รายการ / โอนให้ใคร
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    หมวดหมู่
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    จำนวนเงิน
                  </th>
                  <th scope="col" className="w-24 px-3 py-2.5 text-right">
                    จัดการ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEB]">
                {filtered.map((tx) => (
                  <tr key={tx.id} className="transition-colors hover:bg-[#FAFAF8]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#66655E]">
                      {formatTransactionDate(tx.transaction_date)}
                    </td>
                    <td className="max-w-sm px-4 py-3 font-medium text-[#181816]">
                      <span className="block truncate">{tx.note || tx.category}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-[#66655E]">
                      {tx.category}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 text-right font-mono font-semibold ${
                        tx.type === "income" ? "text-[#15803D]" : "text-[#B91C1C]"
                      }`}
                    >
                      {tx.type === "income" ? "+" : "-"}
                      {formatBaht(tx.amount)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      <div className="inline-flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => onEdit(tx)}
                          aria-label={`แก้ไข ${tx.note || tx.category}`}
                          className="inline-flex h-11 w-11 items-center justify-center text-[#66655E] hover:bg-[#EFEFEB] hover:text-[#181816]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(tx)}
                          aria-label={`ลบ ${tx.note || tx.category}`}
                          className="inline-flex h-11 w-11 items-center justify-center text-[#66655E] hover:bg-[#FDF2F2] hover:text-[#991B1B]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
