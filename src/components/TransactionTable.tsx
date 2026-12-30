import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import type { Transaction, TransactionType } from "../types";
import { formatBaht, formatTransactionDate } from "../lib/format";
import { DogMascot } from "./DogMascot";

interface TransactionTableProps {
  month: string;
  transactions: Transaction[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}

type RangeView = "7d" | "month";
type SortField = "date" | "note" | "category" | "amount";
type SortDir = "asc" | "desc";

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

const THAI_SHORT_DAY_FMT = new Intl.DateTimeFormat("th-TH", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Bangkok",
});

function getBangkokDayStartMs(epochMs: number): number {
  const bkk = new Date(epochMs + BANGKOK_OFFSET_MS);
  return (
    Date.UTC(bkk.getUTCFullYear(), bkk.getUTCMonth(), bkk.getUTCDate(), 0, 0, 0, 0) -
    BANGKOK_OFFSET_MS
  );
}

function getMonthBoundsBangkokMs(monthStr: string): { startMs: number; endMs: number } {
  const [yStr, mStr] = monthStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const startMs = Date.UTC(y, m - 1, 1, 0, 0, 0, 0) - BANGKOK_OFFSET_MS;
  const nextMonthStartMs = Date.UTC(y, m, 1, 0, 0, 0, 0) - BANGKOK_OFFSET_MS;
  return { startMs, endMs: nextMonthStartMs - DAY_MS };
}

export function TransactionTable({
  month,
  transactions,
  loading,
  error,
  onRetry,
  onEdit,
  onDelete,
}: TransactionTableProps) {
  const [rangeView, setRangeView] = useState<RangeView>("7d");
  const [windowOffsetWeeks, setWindowOffsetWeeks] = useState(0);
  const [typeFilter, setTypeFilter] = useState<"all" | TransactionType>("all");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);

  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Reset window offset & page when switching months
  useEffect(() => {
    setWindowOffsetWeeks(0);
    setPage(1);
  }, [month]);

  // Pre-parse timestamps once when transactions change (avoids repeated Date allocations during sort/filter)
  const indexedTransactions = useMemo(() => {
    return transactions.map((tx) => ({
      tx,
      ts: Date.parse(tx.transaction_date) || 0,
      searchText: `${tx.note ?? ""} ${tx.category} ${tx.amount}`.toLowerCase(),
    }));
  }, [transactions]);

  // Compute the 7-day anchor window inside the selected month
  const sevenDayWindow = useMemo(() => {
    const { startMs: monthStart, endMs: monthLastDay } = getMonthBoundsBangkokMs(month);
    const todayDayStart = getBangkokDayStartMs(Date.now());

    // Anchor on the latest transaction in the month (or today if within current month) so the default 7 days always show recent activity
    let latestTxDay = -Infinity;
    for (const item of indexedTransactions) {
      if (item.ts > 0) {
        const d = getBangkokDayStartMs(item.ts);
        if (d > latestTxDay) latestTxDay = d;
      }
    }

    const baseAnchorEnd =
      todayDayStart >= monthStart && todayDayStart <= monthLastDay
        ? Math.max(todayDayStart, Number.isFinite(latestTxDay) ? latestTxDay : todayDayStart)
        : Number.isFinite(latestTxDay)
          ? latestTxDay
          : monthLastDay;

    const clampedAnchorEnd = Math.min(monthLastDay, Math.max(monthStart, baseAnchorEnd));
    const windowEndDay = Math.max(monthStart, clampedAnchorEnd + windowOffsetWeeks * 7 * DAY_MS);
    const windowStartDay = Math.max(monthStart, windowEndDay - 6 * DAY_MS);
    const windowEndExclusive = windowEndDay + DAY_MS;

    const canGoPrev = windowStartDay > monthStart;
    const canGoNext = windowOffsetWeeks < 0;

    const label = `${THAI_SHORT_DAY_FMT.format(new Date(windowStartDay))} - ${THAI_SHORT_DAY_FMT.format(
      new Date(windowEndDay)
    )}`;

    return {
      windowStartDay,
      windowEndExclusive,
      canGoPrev,
      canGoNext,
      label,
    };
  }, [month, indexedTransactions, windowOffsetWeeks]);

  // Filter by 7-day window + type + deferred search query
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const result = indexedTransactions.filter(({ tx, ts, searchText }) => {
      if (rangeView === "7d") {
        if (ts < sevenDayWindow.windowStartDay || ts >= sevenDayWindow.windowEndExclusive) {
          return false;
        }
      }
      if (typeFilter !== "all" && tx.type !== typeFilter) {
        return false;
      }
      if (q && !searchText.includes(q)) {
        return false;
      }
      return true;
    });

    result.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "date":
          cmp = a.ts - b.ts;
          break;
        case "amount":
          cmp = a.tx.amount - b.tx.amount;
          break;
        case "category":
          cmp = a.tx.category.localeCompare(b.tx.category, "th");
          break;
        case "note":
          cmp = (a.tx.note || a.tx.category).localeCompare(b.tx.note || b.tx.category, "th");
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return result;
  }, [indexedTransactions, rangeView, sevenDayWindow, typeFilter, deferredQuery, sortField, sortDir]);

  // Mini subtotal for the currently filtered view (especially handy in 7-day view)
  const viewTotals = useMemo(() => {
    let expense = 0;
    let income = 0;
    for (const { tx } of filtered) {
      if (tx.type === "income") income += tx.amount;
      else expense += tx.amount;
    }
    return { expense, income };
  }, [filtered]);

  // Reset to page 1 when filters or sort change
  useEffect(() => {
    setPage(1);
  }, [rangeView, windowOffsetWeeks, typeFilter, deferredQuery, sortField, sortDir, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStartIndex = (safePage - 1) * pageSize;
  const paginatedRows = useMemo(
    () => filtered.slice(pageStartIndex, pageStartIndex + pageSize),
    [filtered, pageStartIndex, pageSize]
  );

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "date" || field === "amount" ? "desc" : "asc");
    }
  }

  function renderSortIcon(field: SortField) {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" aria-hidden="true" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
    );
  }

  return (
    <section
      aria-label="ตารางรายการรายรับรายจ่าย"
      className="rounded-none border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      {/* Top toolbar: 7-day / Full-month switcher + Search + Type Filter */}
      <div className="space-y-3 border-b border-[var(--border-hairline)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {rangeView === "7d" ? "รายการ 7 วัน" : "รายการทั้งเดือน"}
            </h2>
            {transactions.length > 0 && (
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {filtered.length} รายการ
              </span>
            )}
          </div>

          <div
            className="grid grid-cols-2 border border-[var(--border-hairline)]"
            role="group"
            aria-label="เลือกช่วงแสดงรายการ"
          >
            <button
              type="button"
              onClick={() => setRangeView("7d")}
              aria-pressed={rangeView === "7d"}
              className={`h-9 px-3 text-xs font-semibold transition-colors ${
                rangeView === "7d"
                  ? "bg-[var(--pill-bg)] text-[var(--pill-ink)]"
                  : "bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
              }`}
            >
              ทีละ 7 วัน
            </button>
            <button
              type="button"
              onClick={() => setRangeView("month")}
              aria-pressed={rangeView === "month"}
              className={`h-9 px-3 text-xs font-semibold transition-colors ${
                rangeView === "month"
                  ? "bg-[var(--pill-bg)] text-[var(--pill-ink)]"
                  : "bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
              }`}
            >
              ทั้งเดือน
            </button>
          </div>
        </div>

        {/* 7-day range stepper + mini subtotal */}
        {rangeView === "7d" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--border-hairline)] bg-[var(--bg-table-head)] px-2 py-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!sevenDayWindow.canGoPrev}
                onClick={() => setWindowOffsetWeeks((w) => w - 1)}
                aria-label="ดู 7 วันก่อนหน้า"
                className="flex h-10 w-10 items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="font-mono text-xs font-semibold text-[var(--text-ink)]">
                {sevenDayWindow.label}
              </span>
              <button
                type="button"
                disabled={!sevenDayWindow.canGoNext}
                onClick={() => setWindowOffsetWeeks((w) => Math.min(0, w + 1))}
                aria-label="ดู 7 วันถัดไป"
                className="flex h-10 w-10 items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {filtered.length > 0 && (
              <div className="flex items-center gap-3 px-2 font-mono text-xs">
                <span className="text-[var(--expense)]">-{formatBaht(viewTotals.expense)}</span>
                {viewTotals.income > 0 && (
                  <span className="text-[var(--income)]">+{formatBaht(viewTotals.income)}</span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Search + Type Filter + Mobile Sort */}
        {transactions.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาชื่อ, หมวด หรือยอด..."
                aria-label="ค้นหารายการ"
                className="h-10 w-full rounded-none border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pr-3 pl-9 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="grid grid-cols-3 border border-[var(--border-hairline)]"
                role="group"
                aria-label="กรองประเภท"
              >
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
                        ? "bg-[var(--pill-bg)] text-[var(--pill-ink)]"
                        : "bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {/* Compact sort selector for Mobile (Desktop uses clickable column headers) */}
              <select
                aria-label="เรียงลำดับรายการ"
                value={`${sortField}:${sortDir}`}
                onChange={(e) => {
                  const [f, d] = e.target.value.split(":") as [SortField, SortDir];
                  setSortField(f);
                  setSortDir(d);
                }}
                className="h-10 rounded-none border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0 text-xs leading-[2.5rem] font-medium text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none md:hidden"
              >
                <option value="date:desc">ล่าสุดก่อน</option>
                <option value="date:asc">เก่าสุดก่อน</option>
                <option value="amount:desc">ยอดมากไปน้อย</option>
                <option value="amount:asc">ยอดน้อยไปมาก</option>
                <option value="category:asc">เรียงตามหมวด</option>
                <option value="note:asc">เรียงตามชื่อ</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div
          className="divide-y divide-[var(--border-subtle)] px-4"
          role="status"
          aria-label="กำลังโหลดรายการ"
        >
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex items-center justify-between py-4">
              <div className="space-y-2">
                <div className="h-4 w-40 animate-pulse bg-[var(--bg-subtle)]" />
                <div className="h-3 w-24 animate-pulse bg-[var(--bg-canvas)]" />
              </div>
              <div className="h-4 w-20 animate-pulse bg-[var(--bg-subtle)]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 px-4 py-12 text-center" role="alert">
          <p className="text-sm font-medium text-[var(--expense-ink)]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-11 items-center gap-2 border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ลองใหม่
          </button>
        </div>
      ) : paginatedRows.length === 0 ? (
        <div className="flex flex-col items-center px-4 py-12 text-center">
          <DogMascot mood={query ? "sniffing" : "sleepy"} size={56} />
          <p className="mt-3 text-sm font-semibold text-[var(--text-ink)]">
            {transactions.length === 0
              ? "ยังไม่มีรายการในเดือนนี้"
              : rangeView === "7d" && !query
                ? "ช่วง 7 วันนี้ยังไม่มีรายการ"
                : "น้องหมาหาไม่เจอเลย"}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {transactions.length === 0
              ? 'กดปุ่ม "เพิ่มสลิป" ด้านบน หรือกด Ctrl+V วางรูปสลิปได้เลย'
              : rangeView === "7d"
                ? "ลองกดดูทั้งเดือน หรือเลื่อนดู 7 วันก่อนหน้า"
                : "ลองเปลี่ยนคำค้นหาหรือเลือกดูทั้งหมด"}
          </p>
          {transactions.length > 0 && rangeView === "7d" && (
            <button
              type="button"
              onClick={() => setRangeView("month")}
              className="mt-3 inline-flex h-10 items-center border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
            >
              ดูรายการทั้งเดือน ({transactions.length} รายการ)
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile crisp list (paginated, zero horizontal overflow) */}
          <ul className="divide-y divide-[var(--border-subtle)] md:hidden">
            {paginatedRows.map(({ tx }) => (
              <li key={tx.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <button
                  type="button"
                  onClick={() => onEdit(tx)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
                    {tx.note || tx.category}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    <span>{tx.category}</span>
                    <span className="mx-1.5 text-[var(--border-strong)]">/</span>
                    <span className="font-mono">{formatTransactionDate(tx.transaction_date)}</span>
                  </p>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <span
                    className={`font-mono text-sm font-semibold ${
                      tx.type === "income" ? "text-[var(--income)]" : "text-[var(--expense)]"
                    }`}
                  >
                    {tx.type === "income" ? "+" : "-"}
                    {formatBaht(tx.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDelete(tx)}
                    aria-label={`ลบ ${tx.note || tx.category}`}
                    className="flex h-11 w-11 items-center justify-center text-[var(--text-faint)] hover:bg-[var(--expense-tint)] hover:text-[var(--expense-ink)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop sharp rounded-none sortable Data Table */}
          <div className="hidden md:block">
            <table className="w-full border-collapse rounded-none text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-table-head)] text-xs font-medium text-[var(--text-muted)]">
                  <th
                    scope="col"
                    aria-sort={
                      sortField === "date" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                    }
                    className="px-4 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("date")}
                      className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--text-ink)]"
                    >
                      วัน-เวลา
                      {renderSortIcon("date")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortField === "note" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                    }
                    className="px-4 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("note")}
                      className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--text-ink)]"
                    >
                      รายการ / โอนให้ใคร
                      {renderSortIcon("note")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortField === "category"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("category")}
                      className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--text-ink)]"
                    >
                      หมวดหมู่
                      {renderSortIcon("category")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortField === "amount"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-2.5 text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("amount")}
                      className="inline-flex items-center justify-end gap-1.5 font-medium hover:text-[var(--text-ink)]"
                    >
                      จำนวนเงิน
                      {renderSortIcon("amount")}
                    </button>
                  </th>
                  <th scope="col" className="w-24 px-3 py-2.5 text-right">
                    จัดการ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {paginatedRows.map(({ tx }) => (
                  <tr key={tx.id} className="transition-colors hover:bg-[var(--bg-hover)]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[var(--text-muted)]">
                      {formatTransactionDate(tx.transaction_date)}
                    </td>
                    <td className="max-w-sm px-4 py-3 font-medium text-[var(--text-ink)]">
                      <span className="block truncate">{tx.note || tx.category}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-muted)]">
                      {tx.category}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 text-right font-mono font-semibold ${
                        tx.type === "income" ? "text-[var(--income)]" : "text-[var(--expense)]"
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
                          className="inline-flex h-11 w-11 items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(tx)}
                          aria-label={`ลบ ${tx.note || tx.category}`}
                          className="inline-flex h-11 w-11 items-center justify-center text-[var(--text-muted)] hover:bg-[var(--expense-tint)] hover:text-[var(--expense-ink)]"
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

          {/* Pagination Footer (keeps DOM light & scroll short) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-table-head)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
            <div className="flex items-center gap-2">
              <span className="font-mono">
                {pageStartIndex + 1}-{Math.min(pageStartIndex + pageSize, filtered.length)} /{" "}
                {filtered.length}
              </span>
              <select
                aria-label="จำนวนแถวต่อหน้า"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="h-9 rounded-none border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0 text-xs leading-[2.25rem] text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size} / หน้า
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="หน้าก่อนหน้า"
                className="inline-flex h-10 items-center gap-1 border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 font-medium text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">ก่อนหน้า</span>
              </button>
              <span className="px-2 font-mono font-semibold text-[var(--text-ink)]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="หน้าถัดไป"
                className="inline-flex h-10 items-center gap-1 border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 font-medium text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <span className="hidden sm:inline">ถัดไป</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
