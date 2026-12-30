import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Car,
  ChevronLeft,
  ChevronRight,
  PawPrint,
  Pencil,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  Utensils,
} from "lucide-react";
import type { Transaction, TransactionType } from "../types";
import { formatBaht, formatTransactionDate } from "../lib/format";
import { CategoryBadge, getCategoryVisual } from "./CategoryBadge";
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

function MobileCategoryCircle({ category }: { category: string }) {
  const vis = getCategoryVisual(category);
  const Icon =
    vis.icon === "food"
      ? Utensils
      : vis.icon === "travel"
        ? Car
        : vis.icon === "shop"
          ? ShoppingBag
          : vis.icon === "bill"
            ? Receipt
            : PawPrint;

  return (
    <span
      style={{ backgroundColor: vis.bgVar, color: vis.fgVar }}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
      aria-hidden="true"
    >
      <Icon className="h-4 w-4" />
    </span>
  );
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

  useEffect(() => {
    setWindowOffsetWeeks(0);
    setPage(1);
  }, [month]);

  const indexedTransactions = useMemo(() => {
    return transactions.map((tx) => ({
      tx,
      ts: Date.parse(tx.transaction_date) || 0,
      searchText: `${tx.note ?? ""} ${tx.category} ${tx.amount}`.toLowerCase(),
    }));
  }, [transactions]);

  const sevenDayWindow = useMemo(() => {
    const { startMs: monthStart, endMs: monthLastDay } = getMonthBoundsBangkokMs(month);
    const todayDayStart = getBangkokDayStartMs(Date.now());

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

  const viewTotals = useMemo(() => {
    let expense = 0;
    let income = 0;
    for (const { tx } of filtered) {
      if (tx.type === "income") income += tx.amount;
      else expense += tx.amount;
    }
    return { expense, income };
  }, [filtered]);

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
      className="cozy-card overflow-hidden rounded-2xl"
    >
      {/* Compact cozy toolbar */}
      <div className="space-y-3 border-b border-[var(--border-hairline)] p-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-[var(--text-ink)]">
              {rangeView === "7d" ? "รายการ 7 วัน" : "รายการทั้งเดือน"}
            </h2>
            <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-muted)]">
              {filtered.length}
            </span>

            {rangeView === "7d" && (
              <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1 py-0.5">
                <button
                  type="button"
                  disabled={!sevenDayWindow.canGoPrev}
                  onClick={() => setWindowOffsetWeeks((w) => w - 1)}
                  aria-label="ดู 7 วันก่อนหน้า"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)] disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="px-1.5 font-mono text-xs font-semibold text-[var(--text-ink)]">
                  {sevenDayWindow.label}
                </span>
                <button
                  type="button"
                  disabled={!sevenDayWindow.canGoNext}
                  onClick={() => setWindowOffsetWeeks((w) => Math.min(0, w + 1))}
                  aria-label="ดู 7 วันถัดไป"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)] disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {rangeView === "7d" && filtered.length > 0 && (
              <div className="hidden items-center gap-2 font-mono text-xs font-semibold sm:flex">
                <span className="text-[var(--expense)]">-{formatBaht(viewTotals.expense)}</span>
                {viewTotals.income > 0 && (
                  <span className="text-[var(--income)]">+{formatBaht(viewTotals.income)}</span>
                )}
              </div>
            )}

            <div
              className="inline-grid grid-cols-2 rounded-full bg-[var(--bg-subtle)] p-1"
              role="group"
              aria-label="เลือกช่วงแสดงรายการ"
            >
              <button
                type="button"
                onClick={() => setRangeView("7d")}
                aria-pressed={rangeView === "7d"}
                className={`h-8 rounded-full px-3 text-xs font-semibold transition-colors ${
                  rangeView === "7d"
                    ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                }`}
              >
                ทีละ 7 วัน
              </button>
              <button
                type="button"
                onClick={() => setRangeView("month")}
                aria-pressed={rangeView === "month"}
                className={`h-8 rounded-full px-3 text-xs font-semibold transition-colors ${
                  rangeView === "month"
                    ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                }`}
              >
                ทั้งเดือน
              </button>
            </div>
          </div>
        </div>

        {/* Search + Filter + Mobile Sort */}
        {transactions.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาชื่อ, หมวด หรือยอดเงิน..."
                aria-label="ค้นหารายการ"
                className="h-10 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pr-3 pl-10 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-grid grid-cols-3 rounded-xl bg-[var(--bg-subtle)] p-1"
                role="group"
                aria-label="กรองประเภท"
              >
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
                    className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                      typeFilter === option.value
                        ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="เรียงลำดับรายการ"
                value={`${sortField}:${sortDir}`}
                onChange={(e) => {
                  const [f, d] = e.target.value.split(":") as [SortField, SortDir];
                  setSortField(f);
                  setSortDir(d);
                }}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none md:hidden"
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
          className="divide-y divide-[var(--border-subtle)] px-5"
          role="status"
          aria-label="กำลังโหลดรายการ"
        >
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex items-center justify-between py-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
                <div className="space-y-2">
                  <div className="h-4 w-36 animate-pulse rounded bg-[var(--bg-subtle)]" />
                  <div className="h-3 w-24 animate-pulse rounded bg-[var(--bg-canvas)]" />
                </div>
              </div>
              <div className="h-4 w-20 animate-pulse rounded bg-[var(--bg-subtle)]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 px-4 py-12 text-center" role="alert">
          <p className="text-sm font-medium text-[var(--expense-ink)]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ลองใหม่
          </button>
        </div>
      ) : paginatedRows.length === 0 ? (
        <div className="flex flex-col items-center px-5 py-12 text-center">
          <DogMascot mood={query ? "sniffing" : "sleepy"} size={72} />
          <p className="mt-3 text-base font-bold text-[var(--text-ink)]">
            {transactions.length === 0
              ? "ยังไม่มีรายการในเดือนนี้"
              : rangeView === "7d" && !query
                ? "ช่วง 7 วันนี้ยังไม่มีรายการ"
                : "น้องหมาหาไม่เจอเลย"}
          </p>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
            {transactions.length === 0
              ? "กดเลือกสลิปด้านบน หรือลากรูปสลิปมาวาง น้องหมาจะช่วยอ่านแล้วจดให้ทันที"
              : rangeView === "7d"
                ? "ลองกดดูรายการทั้งเดือน หรือย้อนดู 7 วันก่อนหน้าได้นะ"
                : "ลองเปลี่ยนคำค้นหาหรือสลับเป็นทั้งหมดดูครับ"}
          </p>
          {transactions.length > 0 && rangeView === "7d" && (
            <button
              type="button"
              onClick={() => setRangeView("month")}
              className="mt-4 inline-flex h-10 items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
            >
              ดูทั้งเดือน ({transactions.length} รายการ)
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile scannable list with pastel category icon tiles */}
          <ul className="divide-y divide-[var(--border-subtle)] md:hidden">
            {paginatedRows.map(({ tx }) => (
              <li
                key={tx.id}
                className="flex items-center justify-between gap-2.5 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)]"
              >
                <button
                  type="button"
                  onClick={() => onEdit(tx)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <MobileCategoryCircle category={tx.category} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
                      {tx.note || tx.category}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                      <span>{tx.category}</span>
                      <span className="mx-1.5 opacity-45">/</span>
                      <span className="font-mono">{formatTransactionDate(tx.transaction_date)}</span>
                    </p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-0.5">
                  <span
                    className={`font-mono text-sm font-bold ${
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
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-faint)] hover:bg-[var(--expense-tint)] hover:text-[var(--expense-ink)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop sharp rounded-none sortable Data Table with pastel Category Badges */}
          <div className="hidden md:block">
            <table className="w-full border-collapse rounded-none text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-table-head)] text-xs font-semibold text-[var(--text-muted)]">
                  <th
                    scope="col"
                    aria-sort={
                      sortField === "date" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                    }
                    className="px-5 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("date")}
                      className="inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text-ink)]"
                    >
                      วัน-เวลา
                      {renderSortIcon("date")}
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
                    className="px-4 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("category")}
                      className="inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text-ink)]"
                    >
                      หมวดหมู่
                      {renderSortIcon("category")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortField === "note" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                    }
                    className="px-4 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("note")}
                      className="inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text-ink)]"
                    >
                      รายการ / โอนให้ใคร
                      {renderSortIcon("note")}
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
                    className="px-4 py-3 text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("amount")}
                      className="inline-flex items-center justify-end gap-1.5 font-semibold hover:text-[var(--text-ink)]"
                    >
                      จำนวนเงิน
                      {renderSortIcon("amount")}
                    </button>
                  </th>
                  <th scope="col" className="w-24 px-3 py-3 text-center">
                    จัดการ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {paginatedRows.map(({ tx }) => (
                  <tr key={tx.id} className="transition-colors hover:bg-[var(--bg-hover)]">
                    <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-[var(--text-muted)]">
                      {formatTransactionDate(tx.transaction_date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <CategoryBadge category={tx.category} />
                    </td>
                    <td className="max-w-sm px-4 py-3.5 font-semibold text-[var(--text-ink)]">
                      <span className="block truncate">{tx.note || tx.category}</span>
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3.5 text-right font-mono text-sm font-bold ${
                        tx.type === "income" ? "text-[var(--income)]" : "text-[var(--expense)]"
                      }`}
                    >
                      {tx.type === "income" ? "+" : "-"}
                      {formatBaht(tx.amount)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <div className="inline-flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          onClick={() => onEdit(tx)}
                          aria-label={`แก้ไข ${tx.note || tx.category}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(tx)}
                          aria-label={`ลบ ${tx.note || tx.category}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--expense-tint)] hover:text-[var(--expense-ink)]"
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

          {/* Cozy Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-table-head)] px-4 py-3 text-xs text-[var(--text-muted)] sm:px-5">
            <div className="flex items-center gap-2.5">
              <span className="font-mono font-medium">
                {pageStartIndex + 1}-{Math.min(pageStartIndex + pageSize, filtered.length)} จาก{" "}
                {filtered.length}
              </span>
              <select
                aria-label="จำนวนแถวต่อหน้า"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-ink)] focus:border-[var(--accent-text)] focus:outline-none"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size} / หน้า
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="หน้าก่อนหน้า"
                className="inline-flex h-10 items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">ก่อนหน้า</span>
              </button>
              <span className="px-2 font-mono font-bold text-[var(--text-ink)]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="หน้าถัดไป"
                className="inline-flex h-10 items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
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
