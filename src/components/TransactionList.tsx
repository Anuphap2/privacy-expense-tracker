import { memo, useDeferredValue, useMemo, useState } from "react";
import { ImagePlus, PencilLine, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isUncategorizedExpense,
  UNCATEGORIZED_FILTER,
  UNCATEGORIZED_LABEL,
  type Transaction,
  type TransactionType,
} from "../types";
import {
  formatCount,
  formatDayGroupLabel,
  formatNumber,
  formatTimeOnly,
  formatTransactionDate,
  getBangkokDayKey,
  getDisplayName,
} from "../lib/format";
import { CategoryIcon, CategoryIconTile } from "./CategoryBadge";
import { DogMascot } from "./DogMascot";
import { Modal } from "./Modal";

interface TransactionListProps {
  transactions: Transaction[];
  loading: boolean;
  error: string | null;
  activeCategoryFilter: string | null;
  /** Where day headings stop when the page scrolls, below any fixed header. */
  stickyTop: string;
  onChangeCategoryFilter: (category: string | null) => void;
  onRetry: () => void;
  onSelectTransaction: (tx: Transaction) => void;
  onPickSlips?: () => void;
  onQuickEntry?: () => void;
}

type SortOption = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";

const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: "date_desc", label: "ใหม่สุดก่อน" },
  { value: "date_asc", label: "เก่าสุดก่อน" },
  { value: "amount_desc", label: "ยอดมากก่อน" },
  { value: "amount_asc", label: "ยอดน้อยก่อน" },
];

const TYPE_OPTIONS: Array<{ value: "all" | TransactionType; label: string }> = [
  { value: "all", label: "ทั้งหมด" },
  { value: "expense", label: "รายจ่าย" },
  { value: "income", label: "รายรับ" },
];

interface RowProps {
  tx: Transaction;
  showDate: boolean;
  onSelect: (tx: Transaction) => void;
}

const TransactionRow = memo(function TransactionRow({ tx, showDate, onSelect }: RowProps) {
  const pending = isUncategorizedExpense(tx);
  const isIncome = tx.type === "income";
  const categoryLabel = pending ? UNCATEGORIZED_LABEL : tx.category;
  const name = getDisplayName(tx.note, categoryLabel);
  const time = showDate ? formatTransactionDate(tx.transaction_date) : formatTimeOnly(tx.transaction_date);

  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_64px]">
      <button
        type="button"
        onClick={() => onSelect(tx)}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-subtle)] lg:px-5"
      >
        <CategoryIconTile category={categoryLabel} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 block text-[15px] leading-snug font-medium">{name}</span>
          <span className="mt-0.5 block truncate text-[13px] text-[var(--text-muted)]">
            {pending ? <span className="font-medium text-[var(--warn)]">{categoryLabel}</span> : categoryLabel}
            {" · "}
            {time}
          </span>
        </span>
        <span
          className={`shrink-0 text-[16px] font-semibold sm:text-[17px] ${
            isIncome ? "text-[var(--income)]" : ""
          }`}
        >
          {isIncome ? "+" : "-"}
          {formatNumber(tx.amount)}
        </span>
      </button>
    </li>
  );
});

export const TransactionList = memo(function TransactionList({
  transactions,
  loading,
  error,
  activeCategoryFilter,
  stickyTop,
  onChangeCategoryFilter,
  onRetry,
  onSelectTransaction,
  onPickSlips,
  onQuickEntry,
}: TransactionListProps) {
  const [typeFilter, setTypeFilter] = useState<"all" | TransactionType>("all");
  const [sortOption, setSortOption] = useState<SortOption>("date_desc");
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const deferredQuery = useDeferredValue(query);

  function handleChangeTypeFilter(nextType: "all" | TransactionType) {
    setTypeFilter(nextType);
    if (!activeCategoryFilter) return;
    if (nextType === "expense") {
      if (
        activeCategoryFilter !== UNCATEGORIZED_FILTER &&
        !(EXPENSE_CATEGORIES as readonly string[]).includes(activeCategoryFilter)
      ) {
        onChangeCategoryFilter(null);
      }
    } else if (nextType === "income") {
      if (!(INCOME_CATEGORIES as readonly string[]).includes(activeCategoryFilter)) {
        onChangeCategoryFilter(null);
      }
    }
  }

  const indexed = useMemo(
    () =>
      transactions.map((tx) => ({
        tx,
        time: Date.parse(tx.transaction_date) || 0,
        dayKey: getBangkokDayKey(tx.transaction_date),
        searchText: `${tx.note ?? ""} ${tx.category} ${tx.amount}`.toLowerCase(),
      })),
    [transactions]
  );

  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase().replace(/,/g, "");
    const result = indexed.filter(({ tx, searchText }) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (activeCategoryFilter === UNCATEGORIZED_FILTER) {
        if (!isUncategorizedExpense(tx)) return false;
      } else if (activeCategoryFilter) {
        if (tx.category !== activeCategoryFilter || isUncategorizedExpense(tx)) return false;
      }
      return !needle || searchText.includes(needle);
    });
    return result.sort((a, b) => {
      switch (sortOption) {
        case "date_asc":
          return a.time - b.time;
        case "amount_desc":
          return b.tx.amount - a.tx.amount;
        case "amount_asc":
          return a.tx.amount - b.tx.amount;
        default:
          return b.time - a.time;
      }
    });
  }, [indexed, typeFilter, activeCategoryFilter, deferredQuery, sortOption]);

  const sortedByAmount = sortOption === "amount_desc" || sortOption === "amount_asc";

  const groups = useMemo(() => {
    const byDay = new Map<string, { label: string; spent: number; received: number; rows: Transaction[] }>();
    for (const { tx, dayKey } of filtered) {
      const key = sortedByAmount ? "all" : dayKey;
      let group = byDay.get(key);
      if (!group) {
        group = {
          label: sortedByAmount ? `${formatCount(filtered.length)} รายการ` : formatDayGroupLabel(dayKey),
          spent: 0,
          received: 0,
          rows: [],
        };
        byDay.set(key, group);
      }
      if (tx.type === "income") group.received += tx.amount;
      else group.spent += tx.amount;
      group.rows.push(tx);
    }
    return Array.from(byDay, ([key, group]) => ({ key, ...group }));
  }, [filtered, sortedByAmount]);

  const sheetFilterCount =
    (typeFilter !== "all" ? 1 : 0) + (activeCategoryFilter ? 1 : 0) + (sortOption !== "date_desc" ? 1 : 0);

  function clearEverything() {
    setQuery("");
    setTypeFilter("all");
    setSortOption("date_desc");
    onChangeCategoryFilter(null);
  }

  const showControls = loading || transactions.length > 0 || Boolean(query || sheetFilterCount > 0);

  return (
    <section aria-label="รายการรายรับรายจ่าย">
      {showControls && (
        <div className="flex items-center gap-2 px-4 pb-2 lg:px-5">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="ค้นหาชื่อ หมวด หรือยอดเงิน"
              aria-label="ค้นหารายการ"
              className="field"
              style={{ paddingLeft: 42, height: 44 }}
            />
          </div>
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            aria-label={sheetFilterCount > 0 ? `ตัวกรอง ใช้อยู่ ${sheetFilterCount} อย่าง` : "ตัวกรอง"}
            className={`icon-btn relative ${
              sheetFilterCount > 0 ? "bg-[var(--accent-tint)] text-[var(--accent-text)]" : "bg-[var(--bg-subtle)]"
            }`}
          >
            <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
            {sheetFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[12px] font-semibold text-white">
                {sheetFilterCount}
              </span>
            )}
          </button>
        </div>
      )}

      {(activeCategoryFilter || typeFilter !== "all") && (
        <div className="flex flex-wrap gap-2 px-4 pb-2 lg:px-5">
          {typeFilter !== "all" && (
            <button
              type="button"
              onClick={() => handleChangeTypeFilter("all")}
              aria-label="เลิกกรองประเภท"
              className="chip"
              aria-pressed="true"
            >
              {typeFilter === "income" ? "รายรับ" : "รายจ่าย"}
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {activeCategoryFilter && (
            <button
              type="button"
              onClick={() => onChangeCategoryFilter(null)}
              aria-label="เลิกกรองหมวด"
              className="chip"
              aria-pressed="true"
            >
              {activeCategoryFilter === UNCATEGORIZED_FILTER ? UNCATEGORIZED_LABEL : activeCategoryFilter}{" "}
              {formatCount(filtered.length)} รายการ
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div role="status" aria-label="กำลังโหลดรายการ" className="px-4 lg:px-5">
          {[62, 44, 54, 38, 58].map((width) => (
            <div key={width} className="flex min-h-16 items-center gap-3">
              <div className="skeleton h-11 w-11" style={{ borderRadius: 12 }} />
              <div className="flex-1 space-y-2">
                <div className="skeleton h-4" style={{ width: `${width}%` }} />
                <div className="skeleton h-3 w-20" />
              </div>
              <div className="skeleton h-4 w-16" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <DogMascot mood="worried" size={72} />
          <p className="text-[17px] font-semibold">โหลดรายการไม่ได้</p>
          <p className="max-w-xs text-[15px] text-[var(--text-muted)]">{error}</p>
          <button type="button" onClick={onRetry} className="btn btn-quiet">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ลองใหม่
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-12 text-center">
          <DogMascot mood={transactions.length === 0 ? "sleepy" : "sniffing"} size={84} />
          <p className="mt-4 text-[17px] font-semibold">
            {transactions.length === 0 ? "เดือนนี้ยังไม่มีรายการ" : "ไม่เจอรายการที่ตรงกัน"}
          </p>
          <p className="mt-1 max-w-xs text-[15px] text-[var(--text-muted)]">
            {transactions.length === 0
              ? "ส่งรูปสลิปเข้ามา แอปจะจดยอด วันที่ และชื่อผู้รับให้เอง"
              : "ลองคำค้นอื่น หรือล้างตัวกรองเพื่อดูทั้งหมด"}
          </p>
          {transactions.length === 0 && (onPickSlips || onQuickEntry) ? (
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              {onPickSlips && (
                <button type="button" onClick={onPickSlips} className="btn btn-action">
                  <ImagePlus className="h-[18px] w-[18px]" aria-hidden="true" />
                  เพิ่มสลิป
                </button>
              )}
              {onQuickEntry && (
                <button type="button" onClick={onQuickEntry} className="btn btn-quiet">
                  <PencilLine className="h-[18px] w-[18px]" aria-hidden="true" />
                  จดเอง
                </button>
              )}
            </div>
          ) : transactions.length > 0 ? (
            <button type="button" onClick={clearEverything} className="btn btn-quiet mt-4">
              ดูทั้งหมด {formatCount(transactions.length)} รายการ
            </button>
          ) : null}
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.key} className="day-group pb-2">
            <div
              className="sticky z-10 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-[var(--border-hairline)]/60 bg-[var(--bg-surface)] px-4 py-2 lg:px-5"
              style={{ top: stickyTop }}
            >
              <h3 className="shrink-0 text-[14px] font-semibold text-[var(--text-ink)]">{group.label}</h3>
              <p className="flex flex-wrap items-center justify-end gap-x-2 text-[13px] font-medium text-[var(--text-muted)]">
                {group.received > 0 && (
                  <span className="text-[var(--income)]">+{formatNumber(group.received)}</span>
                )}
                {group.received > 0 && group.spent > 0 && <span aria-hidden="true">·</span>}
                {group.spent > 0 && <span>-{formatNumber(group.spent)}</span>}
              </p>
            </div>
            <ul>
              {group.rows.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} showDate={sortedByAmount} onSelect={onSelectTransaction} />
              ))}
            </ul>
          </section>
        ))
      )}

      <Modal open={filterOpen} title="ตัวกรอง" onClose={() => setFilterOpen(false)}>
        <div className="space-y-5">
          <div>
            <p className="label">ประเภท</p>
            <div className="seg" role="group" aria-label="ประเภท">
              {TYPE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={typeFilter === option.value}
                  onClick={() => handleChangeTypeFilter(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">เรียงลำดับ</p>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="เรียงลำดับ">
              {SORT_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={sortOption === option.value}
                  onClick={() => setSortOption(option.value)}
                  className="chip justify-center"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="label mb-0">หมวด</p>
              {activeCategoryFilter && (
                <button
                  type="button"
                  onClick={() => onChangeCategoryFilter(null)}
                  className="text-[13px] font-medium text-[var(--accent-text)]"
                >
                  ทุกหมวด
                </button>
              )}
            </div>

            {typeFilter !== "income" && (
              <div>
                {typeFilter === "all" && (
                  <p className="mb-1.5 text-[12px] font-medium text-[var(--text-muted)]">รายจ่าย</p>
                )}
                <div className="flex flex-wrap gap-2" role="group" aria-label="หมวดรายจ่าย">
                  <button
                    type="button"
                    aria-pressed={activeCategoryFilter === UNCATEGORIZED_FILTER}
                    onClick={() =>
                      onChangeCategoryFilter(
                        activeCategoryFilter === UNCATEGORIZED_FILTER ? null : UNCATEGORIZED_FILTER
                      )
                    }
                    className="chip"
                  >
                    <CategoryIcon category={UNCATEGORIZED_LABEL} className="h-[17px] w-[17px] shrink-0" />
                    {UNCATEGORIZED_LABEL}
                  </button>
                  {EXPENSE_CATEGORIES.map((category) => (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={activeCategoryFilter === category}
                      onClick={() =>
                        onChangeCategoryFilter(activeCategoryFilter === category ? null : category)
                      }
                      className="chip"
                    >
                      <CategoryIcon category={category} className="h-[17px] w-[17px] shrink-0" />
                      {category}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {typeFilter !== "expense" && (
              <div>
                {typeFilter === "all" && (
                  <p className="mb-1.5 text-[12px] font-medium text-[var(--text-muted)]">รายรับ</p>
                )}
                <div className="flex flex-wrap gap-2" role="group" aria-label="หมวดรายรับ">
                  {INCOME_CATEGORIES.map((category) => (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={activeCategoryFilter === category}
                      onClick={() =>
                        onChangeCategoryFilter(activeCategoryFilter === category ? null : category)
                      }
                      className="chip"
                    >
                      <CategoryIcon category={category} className="h-[17px] w-[17px] shrink-0" />
                      {category}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={clearEverything} className="btn btn-quiet" style={{ minHeight: 48 }}>
              ล้างตัวกรอง
            </button>
            <button type="button" onClick={() => setFilterOpen(false)} className="btn btn-primary">
              ดู {formatCount(filtered.length)} รายการ
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
});
