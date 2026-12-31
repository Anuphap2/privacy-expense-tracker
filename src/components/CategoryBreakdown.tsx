import { memo, useMemo } from "react";
import { SlidersHorizontal } from "lucide-react";
import {
  isTransferTransaction,
  isUncategorizedExpense,
  UNCATEGORIZED_FILTER,
  UNCATEGORIZED_LABEL,
  type Transaction,
} from "../types";
import { formatBahtShort, formatNumber, formatShortMonthLabel } from "../lib/format";
import { CategoryIconTile, getCategoryVisual } from "./CategoryBadge";

interface CategoryBreakdownProps {
  month: string;
  transactions: Transaction[];
  activeCategory: string | null;
  categoryBudgets?: Record<string, number>;
  onSelectCategory: (category: string | null) => void;
  onOpenQuickCategorize?: () => void;
  onEditBudget?: () => void;
}

export const CategoryBreakdown = memo(function CategoryBreakdown({
  month,
  transactions,
  activeCategory,
  categoryBudgets = {},
  onSelectCategory,
  onOpenQuickCategorize,
  onEditBudget,
}: CategoryBreakdownProps) {
  const items = useMemo(() => {
    const totals = new Map<string, number>();
    let sum = 0;
    for (const tx of transactions) {
      if (tx.type !== "expense" || isTransferTransaction(tx)) continue;
      const category = isUncategorizedExpense(tx) ? UNCATEGORIZED_FILTER : tx.category;
      totals.set(category, (totals.get(category) ?? 0) + tx.amount);
      sum += tx.amount;
    }
    if (sum <= 0) return [];
    return Array.from(totals, ([category, amount]) => ({ category, amount, share: amount / sum })).sort(
      (a, b) => b.amount - a.amount
    );
  }, [transactions]);

  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-label="รายจ่ายตามหมวด" className="day-card p-4">
      <div className="mb-2 flex min-h-10 items-center justify-between gap-2">
        <h2 className="text-[16.5px] font-bold tracking-tight">
          จ่ายไปกับอะไร{" "}
          <span className="text-[13.5px] font-medium text-[var(--text-muted)]">
            · {formatShortMonthLabel(month)}
          </span>
        </h2>
        <div className="flex items-center gap-1">
          {onEditBudget && (
            <button
              type="button"
              onClick={onEditBudget}
              className="inline-flex min-h-8 items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 text-[12px] font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)]"
            >
              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              ตั้งงบหมวด
            </button>
          )}
          {activeCategory && (
            <button type="button" onClick={() => onSelectCategory(null)} className="btn btn-text min-h-8 text-[13px]">
              ดูทุกหมวด
            </button>
          )}
        </div>
      </div>

      <ul className="space-y-1">
        {items.map(({ category, amount, share }) => {
          const selected = activeCategory === category;
          const isPending = category === UNCATEGORIZED_FILTER;
          const label = isPending ? UNCATEGORIZED_LABEL : category;
          const percent = Math.round(share * 100);
          const cap = !isPending ? categoryBudgets[category] : undefined;
          const hasCap = typeof cap === "number" && cap > 0;
          const capRatio = hasCap ? amount / cap : null;
          const overCap = capRatio !== null && capRatio > 1;
          const fillPercent = hasCap ? Math.min(100, Math.max(3, (capRatio ?? 0) * 100)) : Math.max(3, Math.min(100, share * 100));
          const barColor = overCap ? "var(--expense-over)" : getCategoryVisual(label).fgVar;

          return (
            <li key={category} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectCategory(selected ? null : category)}
                aria-pressed={selected}
                aria-label={`${label} ${formatNumber(amount)} บาท ${percent}% ดูรายการในหมวดนี้`}
                className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors ${
                  selected ? "bg-[var(--accent-tint)]" : "hover:bg-[var(--bg-hover)]"
                }`}
              >
                <CategoryIconTile category={label} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2 text-[14.5px]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-semibold">{label}</span>
                      {overCap && (
                        <span className="shrink-0 rounded-full bg-[var(--expense-tint)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--expense-ink)]">
                          เกินงบ
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-bold tracking-tight">
                      {formatNumber(amount)}
                      {hasCap ? (
                        <span className="ml-1 text-[12px] font-medium text-[var(--text-muted)]">
                          / {formatBahtShort(cap)}
                        </span>
                      ) : (
                        <span className="ml-2 inline-block w-9 text-right text-[12.5px] font-medium text-[var(--text-muted)]">
                          {percent > 0 ? `${percent}%` : "<1%"}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-[var(--bar-track)]">
                    <span
                      className="block h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${fillPercent}%`,
                        background: overCap
                          ? "var(--chart-over-grad)"
                          : `linear-gradient(90deg, color-mix(in srgb, ${barColor} 68%, transparent) 0%, ${barColor} 100%)`,
                      }}
                    />
                  </span>
                </span>
              </button>
              {isPending && onOpenQuickCategorize && (
                <button
                  type="button"
                  onClick={onOpenQuickCategorize}
                  className="ml-1 inline-flex min-h-10 shrink-0 items-center rounded-xl bg-[var(--warn-tint)] px-3 text-[13px] font-semibold text-[var(--warn)] transition-opacity hover:opacity-90"
                >
                  จัดหมวด
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
});
