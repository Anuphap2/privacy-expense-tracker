import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isUncategorizedExpense,
  type Transaction,
  type TransactionType,
} from "../types";
import {
  formatDayGroupLabel,
  formatNumber,
  formatTimeOnly,
  getBangkokDayKey,
} from "../lib/format";
import { CategoryIconTile } from "./CategoryBadge";
import { DogMascot } from "./DogMascot";
import { Modal } from "./Modal";

interface TransactionListProps {
  month: string;
  transactions: Transaction[];
  loading: boolean;
  error: string | null;
  activeCategoryFilter: string | null;
  onChangeCategoryFilter: (category: string | null) => void;
  onRetry: () => void;
  onSelectTransaction: (tx: Transaction) => void;
}

type RangeView = "7d" | "month";
type SortOption = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";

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

export function TransactionList({
  month,
  transactions,
  loading,
  error,
  activeCategoryFilter,
  onChangeCategoryFilter,
  onRetry,
  onSelectTransaction,
}: TransactionListProps) {
  const [rangeView, setRangeView] = useState<RangeView>("7d");
  const [windowOffsetWeeks, setWindowOffsetWeeks] = useState(0);
  const [typeFilter, setTypeFilter] = useState<"all" | TransactionType>("all");
  const [sortOption, setSortOption] = useState<SortOption>("date_desc");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [filterOpen, setFilterOpen] = useState(false);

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
      dayKey: getBangkokDayKey(tx.transaction_date),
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

    return {
      windowStartDay,
      windowEndExclusive,
      canGoPrev: windowStartDay > monthStart,
      canGoNext: windowOffsetWeeks < 0,
      label: `${THAI_SHORT_DAY_FMT.format(new Date(windowStartDay))} - ${THAI_SHORT_DAY_FMT.format(
        new Date(windowEndDay)
      )}`,
    };
  }, [month, indexedTransactions, windowOffsetWeeks]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    // When actively searching or filtering by category, search across the full month automatically so results aren't hidden!
    const effectiveRange = q || activeCategoryFilter ? "month" : rangeView;

    const result = indexedTransactions.filter(({ tx, ts, searchText }) => {
      if (effectiveRange === "7d") {
        if (ts < sevenDayWindow.windowStartDay || ts >= sevenDayWindow.windowEndExclusive) {
          return false;
        }
      }
      if (typeFilter !== "all" && tx.type !== typeFilter) {
        return false;
      }
      if (activeCategoryFilter) {
        if (activeCategoryFilter === "__uncategorized__") {
          if (!isUncategorizedExpense(tx)) return false;
        } else if (tx.category !== activeCategoryFilter) {
          return false;
        }
      }
      if (q && !searchText.includes(q)) {
        return false;
      }
      return true;
    });

    result.sort((a, b) => {
      switch (sortOption) {
        case "date_asc":
          return a.ts - b.ts;
        case "amount_desc":
          return b.tx.amount - a.tx.amount;
        case "amount_asc":
          return a.tx.amount - b.tx.amount;
        case "date_desc":
        default:
          return b.ts - a.ts;
      }
    });

    return result;
  }, [
    indexedTransactions,
    rangeView,
    sevenDayWindow,
    typeFilter,
    activeCategoryFilter,
    deferredQuery,
    sortOption,
  ]);

  useEffect(() => {
    setPage(1);
  }, [
    rangeView,
    windowOffsetWeeks,
    typeFilter,
    activeCategoryFilter,
    deferredQuery,
    sortOption,
    pageSize,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStartIndex = (safePage - 1) * pageSize;

  const paginatedItems = useMemo(
    () => filtered.slice(pageStartIndex, pageStartIndex + pageSize),
    [filtered, pageStartIndex, pageSize]
  );

  // Group paginated rows by Bangkok calendar day ("วันนี้" / "เมื่อวาน" / "28 ธ.ค.") with daily net totals
  const dayGroups = useMemo(() => {
    // Compute daily totals across all filtered items for that day so totals are accurate even across pages
    const dayNetMap = new Map<string, number>();
    for (const item of filtered) {
      const delta = item.tx.type === "income" ? item.tx.amount : -item.tx.amount;
      dayNetMap.set(item.dayKey, (dayNetMap.get(item.dayKey) ?? 0) + delta);
    }

    // If sorted by amount, keep a single flat list so sort order isn't broken by day grouping
    if (sortOption === "amount_desc" || sortOption === "amount_asc") {
      return [
        {
          dayKey: "__sorted__",
          label: sortOption === "amount_desc" ? "เรียงตามยอดมากไปน้อย" : "เรียงตามยอดน้อยไปมาก",
          net: null as number | null,
          rows: paginatedItems,
        },
      ];
    }

    const groups: Array<{
      dayKey: string;
      label: string;
      net: number | null;
      rows: typeof paginatedItems;
    }> = [];
    const byKey = new Map<string, (typeof groups)[number]>();

    for (const item of paginatedItems) {
      let group = byKey.get(item.dayKey);
      if (!group) {
        group = {
          dayKey: item.dayKey,
          label: formatDayGroupLabel(item.dayKey),
          net: dayNetMap.get(item.dayKey) ?? 0,
          rows: [],
        };
        byKey.set(item.dayKey, group);
        groups.push(group);
      }
      group.rows.push(item);
    }
    return groups;
  }, [filtered, paginatedItems, sortOption]);

  const activeFilterCount =
    (rangeView !== "7d" ? 1 : 0) +
    (typeFilter !== "all" ? 1 : 0) +
    (activeCategoryFilter ? 1 : 0) +
    (sortOption !== "date_desc" ? 1 : 0);

  const allFilterCategories = useMemo(
    () => Array.from(new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])),
    []
  );

  function resetFilters() {
    setRangeView("7d");
    setWindowOffsetWeeks(0);
    setTypeFilter("all");
    setSortOption("date_desc");
    onChangeCategoryFilter(null);
  }

  return (
    <section aria-label="รายการรายรับรายจ่าย" className="space-y-3">
      {/* Single uncluttered row: Search + Filter button (both >= 44px) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาชื่อผู้รับหรือหมวด..."
            aria-label="ค้นหารายการ"
            className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] pr-3 pl-10 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent-text)] focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          aria-label="เปิดตัวกรองและเรียงลำดับ"
          className={`inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
            activeFilterCount > 0
              ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
              : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>ตัวกรอง</span>
          {activeFilterCount > 0 && (
            <span className="tabular-nums inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-bold text-[#FFFFFF]">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* Active category filter pill (only shown when user picked a category) */}
      {activeCategoryFilter && (
        <div className="flex items-center justify-between rounded-xl border border-[var(--accent-text)]/30 bg-[var(--accent-tint)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)]">
          <span>
            กำลังดูหมวด:{" "}
            {activeCategoryFilter === "__uncategorized__" ? "รอจัดหมวด" : activeCategoryFilter} (
            {filtered.length} รายการ)
          </span>
          <button
            type="button"
            onClick={() => onChangeCategoryFilter(null)}
            className="min-h-[36px] rounded-lg px-2 underline"
          >
            ดูทั้งหมด
          </button>
        </div>
      )}

      {/* Main Day-Grouped List */}
      {loading ? (
        <div
          className="cozy-card divide-y divide-[var(--border-subtle)] rounded-2xl px-4"
          role="status"
          aria-label="กำลังโหลดรายการ"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="flex items-center justify-between py-3.5">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
                <div className="space-y-2">
                  <div className="h-4 w-36 animate-pulse rounded bg-[var(--bg-subtle)]" />
                  <div className="h-3 w-20 animate-pulse rounded bg-[var(--bg-canvas)]" />
                </div>
              </div>
              <div className="h-4 w-20 animate-pulse rounded bg-[var(--bg-subtle)]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          className="cozy-card flex flex-col items-center gap-3 rounded-2xl px-4 py-12 text-center"
          role="alert"
        >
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
      ) : paginatedItems.length === 0 ? (
        <div className="cozy-card flex flex-col items-center rounded-2xl px-5 py-10 text-center">
          <DogMascot mood={query ? "sniffing" : "sleepy"} size={68} />
          <p className="mt-3 text-sm font-bold text-[var(--text-ink)]">
            {transactions.length === 0
              ? "ยังไม่มีรายการในเดือนนี้"
              : rangeView === "7d" && !query && !activeCategoryFilter
                ? `ช่วง ${sevenDayWindow.label} ยังไม่มีรายการ`
                : "ไม่พบรายการที่ตรงเงื่อนไข"}
          </p>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
            {transactions.length === 0
              ? "แตะปุ่มเพิ่มสลิป หรือลากสลิปวางลงหน้าเว็บได้เลย"
              : "ลองดูรายการทั้งเดือน หรือล้างตัวกรองดูครับ"}
          </p>
          {transactions.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setRangeView("month");
                setTypeFilter("all");
                onChangeCategoryFilter(null);
              }}
              className="mt-3 inline-flex h-11 items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
            >
              ดูรายการทั้งเดือน ({transactions.length} รายการ)
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {dayGroups.map((group) => (
            <div key={group.dayKey}>
              {/* Day Group Header: "วันนี้" + Daily Net Total */}
              <div className="flex items-center justify-between px-1 pb-1.5 text-xs font-bold">
                <span className="text-[var(--text-muted)]">{group.label}</span>
                {group.net !== null && (
                  <span
                    className={`tabular-nums ${
                      group.net >= 0 ? "text-[var(--income)]" : "text-[var(--text-muted)]"
                    }`}
                  >
                    {group.net >= 0 ? "+" : "-"}
                    {formatNumber(Math.abs(group.net))}
                  </span>
                )}
              </div>

              {/* Clean grouped rows (min 58px height, zero delete icon, time-only subtitle) */}
              <div className="cozy-card divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl">
                {group.rows.map(({ tx }) => {
                  const uncategorized = isUncategorizedExpense(tx);
                  const isIncome = tx.type === "income";
                  const amountText = `${isIncome ? "+" : "-"}${formatNumber(tx.amount)}`;

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => onSelectTransaction(tx)}
                      className="flex min-h-[58px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:px-4"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <CategoryIconTile category={tx.category} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
                            {tx.note || tx.category}
                          </p>
                          <p className="mt-0.5 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                            <span
                              className={
                                uncategorized ? "font-semibold text-[var(--warn)]" : undefined
                              }
                            >
                              {uncategorized ? "รอจัดหมวด" : tx.category}
                            </span>
                            <span className="tabular-nums opacity-80">
                              {formatTimeOnly(tx.transaction_date)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <span
                        className={`tabular-nums shrink-0 text-sm font-bold ${
                          isIncome ? "text-[var(--income)]" : "text-[var(--expense)]"
                        }`}
                      >
                        {amountText}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Compact 7-day & Pagination Bar (all buttons >= 44px) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--text-muted)]">
            <div className="flex items-center gap-1.5">
              {rangeView === "7d" && !deferredQuery && !activeCategoryFilter ? (
                <div className="inline-flex items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  <button
                    type="button"
                    disabled={!sevenDayWindow.canGoPrev}
                    onClick={() => setWindowOffsetWeeks((w) => w - 1)}
                    aria-label="7 วันก่อนหน้า"
                    className="flex h-11 w-11 items-center justify-center rounded-l-xl text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="tabular-nums px-1.5 font-semibold text-[var(--text-ink)]">
                    {sevenDayWindow.label}
                  </span>
                  <button
                    type="button"
                    disabled={!sevenDayWindow.canGoNext}
                    onClick={() => setWindowOffsetWeeks((w) => Math.min(0, w + 1))}
                    aria-label="7 วันถัดไป"
                    className="flex h-11 w-11 items-center justify-center rounded-r-xl text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <span className="tabular-nums font-semibold text-[var(--text-muted)]">
                  ทั้งหมด {filtered.length} รายการ
                </span>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="หน้าก่อนหน้า"
                  className="inline-flex h-11 items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>ก่อนหน้า</span>
                </button>
                <span className="tabular-nums px-1.5 font-bold text-[var(--text-ink)]">
                  {safePage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="หน้าถัดไป"
                  className="inline-flex h-11 items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
                >
                  <span>ถัดไป</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filter & Sort Bottom Sheet (all touch targets >= 44px) */}
      <Modal open={filterOpen} title="ตัวกรองและเรียงลำดับ" onClose={() => setFilterOpen(false)}>
        <div className="space-y-5 text-xs">
          <div>
            <p className="mb-2 font-semibold text-[var(--text-muted)]">ช่วงเวลาที่แสดง</p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { value: "7d", label: "ทีละ 7 วัน" },
                  { value: "month", label: "ทั้งเดือน" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRangeView(opt.value)}
                  aria-pressed={rangeView === opt.value}
                  className={`h-11 rounded-xl border font-bold transition-colors ${
                    rangeView === opt.value
                      ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 font-semibold text-[var(--text-muted)]">ประเภท</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: "all", label: "ทั้งหมด" },
                  { value: "expense", label: "รายจ่าย" },
                  { value: "income", label: "รายรับ" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTypeFilter(opt.value)}
                  aria-pressed={typeFilter === opt.value}
                  className={`h-11 rounded-xl border font-bold transition-colors ${
                    typeFilter === opt.value
                      ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 font-semibold text-[var(--text-muted)]">หมวดหมู่</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onChangeCategoryFilter(null)}
                aria-pressed={activeCategoryFilter === null}
                className={`h-11 rounded-full border px-3.5 font-semibold ${
                  activeCategoryFilter === null
                    ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                }`}
              >
                ทุกหมวด
              </button>
              <button
                type="button"
                onClick={() => onChangeCategoryFilter("__uncategorized__")}
                aria-pressed={activeCategoryFilter === "__uncategorized__"}
                className={`h-11 rounded-full border px-3.5 font-semibold ${
                  activeCategoryFilter === "__uncategorized__"
                    ? "border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                }`}
              >
                รอจัดหมวด
              </button>
              {allFilterCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onChangeCategoryFilter(cat)}
                  aria-pressed={activeCategoryFilter === cat}
                  className={`h-11 rounded-full border px-3.5 font-semibold ${
                    activeCategoryFilter === cat
                      ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 font-semibold text-[var(--text-muted)]">เรียงลำดับ</p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { value: "date_desc", label: "ล่าสุดก่อน" },
                  { value: "date_asc", label: "เก่าสุดก่อน" },
                  { value: "amount_desc", label: "ยอดมากไปน้อย" },
                  { value: "amount_asc", label: "ยอดน้อยไปมาก" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSortOption(opt.value)}
                  aria-pressed={sortOption === opt.value}
                  className={`h-11 rounded-xl border font-bold transition-colors ${
                    sortOption === opt.value
                      ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 font-semibold text-[var(--text-muted)]">จำนวนรายการต่อหน้า</p>
            <div className="grid grid-cols-3 gap-2">
              {PAGE_SIZE_OPTIONS.map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setPageSize(size)}
                  aria-pressed={pageSize === size}
                  className={`tabular-nums h-11 rounded-xl border font-bold transition-colors ${
                    pageSize === size
                      ? "border-[var(--accent-text)] bg-[var(--accent-tint)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  }`}
                >
                  {size} รายการ
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button
              type="button"
              onClick={resetFilters}
              className="h-12 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
            >
              รีเซ็ต
            </button>
            <button
              type="button"
              onClick={() => setFilterOpen(false)}
              className="h-12 flex-1 rounded-xl bg-[var(--accent)] text-sm font-bold text-[#FFFFFF] hover:bg-[var(--accent-hover)]"
            >
              ดูผลลัพธ์ ({filtered.length} รายการ)
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
