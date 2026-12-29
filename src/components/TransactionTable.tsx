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
    <section aria-label="รายการธุรกรรมประจำเดือน" className="border border-[#141413] bg-[#FFFFFF]">
      <div className="flex flex-col gap-3 border-b border-[#141413] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#141413]">รายการธุรกรรม</h2>
          <span className="font-mono text-xs text-[#57564F]">({filtered.length} รายการ)</span>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#57564F]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาหมวดหมู่หรือโน้ต..."
              aria-label="ค้นหารายการธุรกรรม"
              className="h-11 w-full rounded-none border border-[#D8D8D2] bg-[#F7F7F5] pr-3 pl-9 text-sm text-[#141413] placeholder:text-[#75746B] focus:border-[#166534] focus:bg-[#FFFFFF] focus:outline-none sm:w-56"
            />
          </div>

          <div className="grid grid-cols-3 border border-[#D8D8D2]" role="group" aria-label="กรองตามประเภท">
            {(
              [
                { value: "all", label: "ทั้งหมด" },
                { value: "expense", label: "รายจ่าย" },
                { value: "income", label: "รายรับ" },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setTypeFilter(option.value)}
                aria-pressed={typeFilter === option.value}
                className={`h-11 px-3 text-xs font-semibold ${
                  typeFilter === option.value
                    ? "bg-[#141413] text-[#FFFFFF]"
                    : "bg-[#FFFFFF] text-[#57564F] hover:bg-[#EFEFEA] hover:text-[#141413]"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="px-4 py-12 text-center text-sm text-[#57564F]" role="status">
          กำลังโหลดรายการจาก Cloudflare D1...
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 px-4 py-10 text-center" role="alert">
          <p className="text-sm font-medium text-[#991B1B]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-11 items-center gap-2 rounded-none border border-[#141413] bg-[#FFFFFF] px-4 text-sm font-medium text-[#141413] hover:bg-[#EFEFEA]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ลองโหลดใหม่
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-4 py-12 text-center">
          <p className="text-sm font-medium text-[#141413]">
            {transactions.length === 0
              ? "ยังไม่มีรายการธุรกรรมในเดือนนี้"
              : "ไม่พบรายการที่ตรงกับตัวกรอง"}
          </p>
          <p className="mt-1 text-xs text-[#57564F]">
            {transactions.length === 0
              ? "อัปโหลดสลิป กด Ctrl+V วางภาพ หรือกรอกรายการใหม่ด้านบนเพื่อเริ่มต้น"
              : "ลองเปลี่ยนคำค้นหาหรือสลับตัวกรองประเภทเป็น ทั้งหมด"}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile sharp ledger list (zero horizontal overflow) */}
          <ul className="divide-y divide-[#D8D8D2] md:hidden">
            {filtered.map((tx) => (
              <li key={tx.id} className="flex items-start justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-block border px-1.5 py-0.5 text-[11px] font-semibold ${
                        tx.type === "income"
                          ? "border-[#15803D] bg-[#F0FDF4] text-[#166534]"
                          : "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
                      }`}
                    >
                      {tx.type === "income" ? "รายรับ" : "รายจ่าย"}
                    </span>
                    <span className="text-sm font-semibold text-[#141413]">{tx.category}</span>
                    {tx.slip_hash && (
                      <span className="border border-[#D8D8D2] bg-[#F7F7F5] px-1.5 py-0.5 font-mono text-[10px] text-[#57564F]">
                        OCR
                      </span>
                    )}
                  </div>
                  {tx.note && <p className="mt-1 break-words text-sm text-[#57564F]">{tx.note}</p>}
                  <p className="mt-1 font-mono text-xs text-[#57564F]">
                    {formatTransactionDate(tx.transaction_date)}
                  </p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    className={`font-mono text-sm font-semibold ${
                      tx.type === "income" ? "text-[#15803D]" : "text-[#B91C1C]"
                    }`}
                  >
                    {tx.type === "income" ? "+" : "-"}
                    {formatBaht(tx.amount)}
                  </span>
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => onEdit(tx)}
                      aria-label={`แก้ไขรายการ ${tx.category} ${formatBaht(tx.amount)}`}
                      className="flex h-11 w-11 items-center justify-center text-[#57564F] hover:bg-[#EFEFEA] hover:text-[#141413]"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(tx)}
                      aria-label={`ลบรายการ ${tx.category} ${formatBaht(tx.amount)}`}
                      className="flex h-11 w-11 items-center justify-center text-[#991B1B] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop sharp rounded-none ledger table */}
          <div className="hidden md:block">
            <table className="w-full border-collapse rounded-none text-left text-sm">
              <thead>
                <tr className="border-b border-[#141413] bg-[#F7F7F5] text-xs font-semibold text-[#57564F]">
                  <th scope="col" className="px-4 py-3">
                    วัน-เวลา
                  </th>
                  <th scope="col" className="px-4 py-3">
                    ประเภท
                  </th>
                  <th scope="col" className="px-4 py-3">
                    หมวดหมู่
                  </th>
                  <th scope="col" className="px-4 py-3">
                    รายการ / โอนให้ใคร
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    จำนวนเงิน
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    จัดการ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D8D8D2]">
                {filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F7F7F5]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#57564F]">
                      {formatTransactionDate(tx.transaction_date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-block rounded-none border px-2 py-0.5 text-xs font-semibold ${
                          tx.type === "income"
                            ? "border-[#15803D] bg-[#F0FDF4] text-[#166534]"
                            : "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
                        }`}
                      >
                        {tx.type === "income" ? "รายรับ" : "รายจ่าย"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-[#141413]">
                      {tx.category}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-[#57564F]">
                      <div className="flex items-center gap-2">
                        <span className="truncate">{tx.note || "-"}</span>
                        {tx.slip_hash && (
                          <span
                            title={`SHA-256: ${tx.slip_hash}`}
                            className="shrink-0 border border-[#D8D8D2] bg-[#F7F7F5] px-1.5 py-0.5 font-mono text-[10px] text-[#57564F]"
                          >
                            OCR
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 text-right font-mono font-semibold ${
                        tx.type === "income" ? "text-[#15803D]" : "text-[#B91C1C]"
                      }`}
                    >
                      {tx.type === "income" ? "+" : "-"}
                      {formatBaht(tx.amount)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onEdit(tx)}
                          aria-label={`แก้ไขรายการ ${tx.category} ${formatBaht(tx.amount)}`}
                          className="inline-flex h-11 w-11 items-center justify-center text-[#57564F] hover:bg-[#EFEFEA] hover:text-[#141413]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(tx)}
                          aria-label={`ลบรายการ ${tx.category} ${formatBaht(tx.amount)}`}
                          className="inline-flex h-11 w-11 items-center justify-center text-[#991B1B] hover:bg-[#FEF2F2]"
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
