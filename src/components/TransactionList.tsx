import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Globe, ImagePlus, PencilLine, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isTransferTransaction,
  isUncategorizedExpense,
  TRANSFER_CATEGORY,
  UNCATEGORIZED_FILTER,
  UNCATEGORIZED_LABEL,
  type SearchTransactionsResponse,
  type Transaction,
  type TransactionType,
} from "../types";
import { searchTransactions } from "../lib/api";
import {
  formatBahtShort,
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
type FilterType = "all" | TransactionType | "transfer";

const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: "date_desc", label: "ใหม่สุดก่อน" },
  { value: "date_asc", label: "เก่าสุดก่อน" },
  { value: "amount_desc", label: "ยอดมากก่อน" },
  { value: "amount_asc", label: "ยอดน้อยก่อน" },
];

const TYPE_OPTIONS: Array<{ value: FilterType; label: string }> = [
  { value: "all", label: "ทั้งหมด" },
  { value: "expense", label: "รายจ่าย" },
  { value: "income", label: "รายรับ" },
  { value: "transfer", label: "โอนเอง" },
];

interface RowProps {
  tx: Transaction;
  showDate: boolean;
  onSelect: (tx: Transaction) => void;
}

const TransactionRow = memo(function TransactionRow({ tx, showDate, onSelect }: RowProps) {
  const transfer = isTransferTransaction(tx);
  const pending = isUncategorizedExpense(tx);
  const isIncome = !transfer && tx.type === "income";
  const categoryLabel = transfer ? TRANSFER_CATEGORY : pending ? UNCATEGORIZED_LABEL : tx.category;
  const name = getDisplayName(tx.note, categoryLabel);
  const time = showDate ? formatTransactionDate(tx.transaction_date) : formatTimeOnly(tx.transaction_date);

  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_64px]">
      <button
        type="button"
        onClick={() => onSelect(tx)}
        className="flex min-h-[66px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-subtle)]"
      >
        <CategoryIconTile category={categoryLabel} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 block text-[15px] leading-snug font-semibold tracking-[-0.01em]">
            {name}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-[var(--text-muted)]">
            {transfer ? (
              <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-muted)]">
                โอนเอง · ไม่นับยอด
              </span>
            ) : pending ? (
              <span className="font-semibold text-[var(--warn)]">{categoryLabel}</span>
            ) : (
              <span>{categoryLabel}</span>
            )}
            <span aria-hidden="true">·</span>
            <span>{time}</span>
          </span>
        </span>
        <span
          className={`shrink-0 text-[16px] font-bold tracking-tight sm:text-[17px] ${
            transfer
              ? "text-[var(--text-muted)]"
              : isIncome
                ? "text-[var(--income)]"
                : "text-[var(--text-ink)]"
          }`}
        >
          {transfer ? "" : isIncome ? "+" : "-"}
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
  stickyTop: _stickyTop,
  onChangeCategoryFilter,
  onRetry,
  onSelectTransaction,
  onPickSlips,
  onQuickEntry,
}: TransactionListProps) {
  const [typeFilter, setTypeFilter] = useState<FilterType>("all");
  const [sortOption, setSortOption] = useState<SortOption>("date_desc");
  const [query, setQuery] = useState("");
  const [globalScope, setGlobalScope] = useState(false);
  const [globalResult, setGlobalResult] = useState<SearchTransactionsResponse | null>(null);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const deferredQuery = useDeferredValue(query);
  const searchReqRef = useRef(0);

  const trimmedQuery = query.trim();
  const isGlobalActive = globalScope && trimmedQuery.length > 0;

  useEffect(() => {
    if (!isGlobalActive) {
      setGlobalResult(null);
      setGlobalLoading(false);
      setGlobalError(null);
      return;
    }
    const reqId = (searchReqRef.current += 1);
    setGlobalLoading(true);
    setGlobalError(null);
    const timer = window.setTimeout(() => {
      searchTransactions(trimmedQuery)
        .then((res) => {
          if (searchReqRef.current !== reqId) return;
          setGlobalResult(res);
          setGlobalError(null);
        })
        .catch((err) => {
          if (searchReqRef.current !== reqId) return;
          setGlobalError(err instanceof Error ? err.message : "ค้นหาไม่สำเร็จ");
        })
        .finally(() => {
          if (searchReqRef.current === reqId) {
            setGlobalLoading(false);
          }
        });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [isGlobalActive, trimmedQuery, transactions]);

  function handleChangeTypeFilter(nextType: FilterType) {
    setTypeFilter(nextType);
    if (!activeCategoryFilter) return;
    if (nextType === "transfer") {
      onChangeCategoryFilter(null);
      return;
    }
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
      const transfer = isTransferTransaction(tx);
      if (typeFilter === "transfer") {
        if (!transfer) return false;
      } else if (typeFilter !== "all") {
        if (transfer || tx.type !== typeFilter) return false;
      }
      if (activeCategoryFilter === UNCATEGORIZED_FILTER) {
        if (!isUncategorizedExpense(tx)) return false;
      } else if (activeCategoryFilter) {
        if (transfer || tx.category !== activeCategoryFilter || isUncategorizedExpense(tx)) return false;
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
      if (!isTransferTransaction(tx)) {
        if (tx.type === "income") group.received += tx.amount;
        else group.spent += tx.amount;
      }
      group.rows.push(tx);
    }
    return Array.from(byDay, ([key, group]) => ({ key, ...group }));
  }, [filtered, sortedByAmount]);

  const sheetFilterCount =
    (typeFilter !== "all" ? 1 : 0) + (activeCategoryFilter ? 1 : 0) + (sortOption !== "date_desc" ? 1 : 0);

  function clearEverything() {
    setQuery("");
    setGlobalScope(false);
    setTypeFilter("all");
    setSortOption("date_desc");
    onChangeCategoryFilter(null);
  }

  const showControls = loading || transactions.length > 0 || Boolean(query || sheetFilterCount > 0 || globalScope);

  return (
    <section aria-label="รายการรายรับรายจ่าย">
      {showControls && (
        <div className="space-y-2 px-4 pb-3 lg:px-5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={globalScope ? "ค้นหาทุกเดือน ชื่อ หมวด หรือยอดเงิน" : "ค้นหาชื่อ หมวด หรือยอดเงิน"}
                aria-label="ค้นหารายการ"
                className="field"
                style={{ paddingLeft: 42, paddingRight: query ? 38 : 14, height: 44 }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="ล้างคำค้นหา"
                  className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setFilterOpen(true)}
              aria-label={sheetFilterCount > 0 ? `ตัวกรอง ใช้อยู่ ${sheetFilterCount} อย่าง` : "ตัวกรอง"}
              className={`icon-btn relative border border-[var(--border-hairline)] ${
                sheetFilterCount > 0
                  ? "bg-[var(--accent-tint)] text-[var(--accent-text)]"
                  : "bg-[var(--bg-card)]"
              }`}
            >
              <SlidersHorizontal className="h-[19px] w-[19px]" aria-hidden="true" />
              {sheetFilterCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-bold text-white">
                  {sheetFilterCount}
                </span>
              )}
            </button>
          </div>

          {(trimmedQuery.length > 0 || globalScope) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-[12.5px] font-semibold">
                <button
                  type="button"
                  aria-pressed={!globalScope}
                  onClick={() => setGlobalScope(false)}
                  className={`rounded-full px-3 py-1 transition-colors ${
                    !globalScope
                      ? "bg-[var(--bg-card)] text-[var(--text-ink)] shadow-xs"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  เดือนนี้
                </button>
                <button
                  type="button"
                  aria-pressed={globalScope}
                  onClick={() => setGlobalScope(true)}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 transition-colors ${
                    globalScope
                      ? "bg-[var(--accent-bg)] text-white shadow-xs"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  ทุกเดือน
                </button>
              </div>
              {isGlobalActive && globalResult && !globalLoading && (
                <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
                  พบ <strong className="text-[var(--text-ink)]">{formatCount(globalResult.summary.count)}</strong> รายการ
                  {globalResult.summary.expense > 0 && (
                    <> · จ่าย <strong className="text-[var(--text-ink)]">{formatBahtShort(globalResult.summary.expense)}</strong></>
                  )}
                  {globalResult.summary.income > 0 && (
                    <> · รับ <strong className="text-[var(--income)]">{formatBahtShort(globalResult.summary.income)}</strong></>
                  )}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {!isGlobalActive && (activeCategoryFilter || typeFilter !== "all") && (
        <div className="flex flex-wrap gap-2 px-4 pb-3 lg:px-5">
          {typeFilter !== "all" && (
            <button
              type="button"
              onClick={() => handleChangeTypeFilter("all")}
              aria-label="เลิกกรองประเภท"
              className="chip min-h-9 px-3 text-[13.5px]"
              aria-pressed="true"
            >
              {typeFilter === "income" ? "รายรับ" : typeFilter === "transfer" ? "โอนเอง" : "รายจ่าย"}
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {activeCategoryFilter && (
            <button
              type="button"
              onClick={() => onChangeCategoryFilter(null)}
              aria-label="เลิกกรองหมวด"
              className="chip min-h-9 px-3 text-[13.5px]"
              aria-pressed="true"
            >
              {activeCategoryFilter === UNCATEGORIZED_FILTER ? UNCATEGORIZED_LABEL : activeCategoryFilter}{" "}
              {formatCount(filtered.length)} รายการ
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {isGlobalActive ? (
        globalLoading ? (
          <div role="status" aria-label="กำลังค้นหาทุกเดือน" className="mx-4 lg:mx-5">
            <div className="day-card divide-y divide-[var(--border-hairline)]">
              {[58, 42, 64].map((width) => (
                <div key={width} className="flex min-h-16 items-center gap-3 px-3.5">
                  <div className="skeleton h-11 w-11 rounded-[14px]" />
                  <div className="flex-1 space-y-2">
                    <div className="skeleton h-4" style={{ width: `${width}%` }} />
                    <div className="skeleton h-3 w-24" />
                  </div>
                  <div className="skeleton h-4 w-16" />
                </div>
              ))}
            </div>
          </div>
        ) : globalError ? (
          <div role="alert" className="mx-4 rounded-2xl bg-[var(--expense-tint)] px-4 py-3 text-[14px] text-[var(--expense-ink)] lg:mx-5">
            {globalError}
          </div>
        ) : !globalResult || globalResult.transactions.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <DogMascot mood="sniffing" size={80} />
            <p className="mt-4 text-[17px] font-bold">ไม่เจอ “{trimmedQuery}” ในเดือนไหนเลย</p>
            <p className="mt-1 max-w-xs text-[14.5px] text-[var(--text-muted)]">
              ลองค้นหาด้วยชื่อร้านบางส่วน หมวดหมู่ หรือยอดเงิน
            </p>
          </div>
        ) : (
          <div className="mx-4 mb-3 lg:mx-5">
            <div className="day-card">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-3.5 py-2">
                <h3 className="text-[13px] font-bold text-[var(--text-muted)]">
                  ผลการค้นหาทุกเดือน ({formatCount(globalResult.summary.count)})
                </h3>
              </div>
              <ul className="divide-y divide-[var(--border-hairline)]">
                {globalResult.transactions.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} showDate onSelect={onSelectTransaction} />
                ))}
              </ul>
            </div>
          </div>
        )
      ) : loading ? (
        <div role="status" aria-label="กำลังโหลดรายการ" className="mx-4 lg:mx-5">
          <div className="day-card divide-y divide-[var(--border-hairline)]">
            {[62, 44, 54, 38, 58].map((width) => (
              <div key={width} className="flex min-h-16 items-center gap-3 px-3.5">
                <div className="skeleton h-11 w-11 rounded-[14px]" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-4" style={{ width: `${width}%` }} />
                  <div className="skeleton h-3 w-20" />
                </div>
                <div className="skeleton h-4 w-16" />
              </div>
            ))}
          </div>
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <DogMascot mood="worried" size={72} />
          <p className="text-[17px] font-bold">โหลดรายการไม่ได้</p>
          <p className="max-w-xs text-[14.5px] text-[var(--text-muted)]">{error}</p>
          <button type="button" onClick={onRetry} className="btn btn-quiet">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ลองใหม่
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-12 text-center">
          <DogMascot mood={transactions.length === 0 ? "sleepy" : "sniffing"} size={84} />
          <p className="mt-4 text-[17px] font-bold">
            {transactions.length === 0 ? "เดือนนี้ยังไม่มีรายการ" : "ไม่เจอรายการในเดือนนี้"}
          </p>
          <p className="mt-1 max-w-xs text-[14.5px] text-[var(--text-muted)]">
            {transactions.length === 0
              ? "ส่งรูปสลิปเข้ามา แอปจะจดยอด วันที่ และชื่อผู้รับให้เอง"
              : "ลองสลับไปค้นหาทุกเดือน หรือล้างตัวกรองเพื่อดูทั้งหมด"}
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
          ) : (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {trimmedQuery.length > 0 && (
                <button type="button" onClick={() => setGlobalScope(true)} className="btn btn-primary min-h-11">
                  <Globe className="h-4 w-4" aria-hidden="true" />
                  ค้นหา “{trimmedQuery}” ทุกเดือน
                </button>
              )}
              {transactions.length > 0 && (
                <button type="button" onClick={clearEverything} className="btn btn-quiet">
                  ดูทั้งหมด {formatCount(transactions.length)} รายการ
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 px-4 pb-2 lg:px-5">
          {groups.map((group) => (
            <section key={group.key} className="day-group day-card">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-3.5 py-2.5">
                <h3 className="shrink-0 text-[13.5px] font-bold text-[var(--text-ink)]">{group.label}</h3>
                <p className="flex flex-wrap items-center justify-end gap-x-2 text-[12.5px] font-semibold text-[var(--text-muted)]">
                  {group.received > 0 && (
                    <span className="text-[var(--income)]">+{formatNumber(group.received)}</span>
                  )}
                  {group.received > 0 && group.spent > 0 && <span aria-hidden="true">·</span>}
                  {group.spent > 0 && <span>-{formatNumber(group.spent)}</span>}
                </p>
              </div>
              <ul className="divide-y divide-[var(--border-hairline)]">
                {group.rows.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} showDate={sortedByAmount} onSelect={onSelectTransaction} />
                ))}
              </ul>
            </section>
          ))}
        </div>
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
          {typeFilter !== "transfer" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="label mb-0">หมวด</p>
                {activeCategoryFilter && (
                  <button
                    type="button"
                    onClick={() => onChangeCategoryFilter(null)}
                    className="text-[13px] font-semibold text-[var(--accent-text)]"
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
                      <CategoryIcon
                        category={UNCATEGORIZED_LABEL}
                        tinted={activeCategoryFilter !== UNCATEGORIZED_FILTER}
                        className="h-[17px] w-[17px] shrink-0"
                      />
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
                        <CategoryIcon
                          category={category}
                          tinted={activeCategoryFilter !== category}
                          className="h-[17px] w-[17px] shrink-0"
                        />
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
                        <CategoryIcon
                          category={category}
                          tinted={activeCategoryFilter !== category}
                          className="h-[17px] w-[17px] shrink-0"
                        />
                        {category}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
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
