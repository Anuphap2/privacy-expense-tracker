import { memo, useMemo } from "react";
import {
  isUncategorizedExpense,
  UNCATEGORIZED_FILTER,
  UNCATEGORIZED_LABEL,
  type Transaction,
} from "../types";
import { formatNumber, formatShortMonthLabel } from "../lib/format";
import { CategoryIconTile, getCategoryVisual } from "./CategoryBadge";

interface CategoryBreakdownProps {
  month: string;
  transactions: Transaction[];
  activeCategory: string | null;
  onSelectCategory: (category: string | null) => void;
  onOpenQuickCategorize?: () => void;
}

export const CategoryBreakdown = memo(function CategoryBreakdown({
  month,
  transactions,
  activeCategory,
  onSelectCategory,
  onOpenQuickCategorize,
}: CategoryBreakdownProps) {
  const items = useMemo(() => {
    const totals = new Map<string, number>();
    let sum = 0;
    for (const tx of transactions) {
      if (tx.type !== "expense") continue;
      const category = isUncategorizedExpense(tx) ? UNCATEGORIZED_FILTER : tx.category;
      totals.set(category, (totals.get(category) ?? 0) + tx.amount);
      sum += tx.amount;
    }
    return Array.from(totals, ([category, amount]) => ({ category, amount, share: amount / sum })).sort(
      (a, b) => b.amount - a.amount
    );
  }, [transactions]);

  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-label="รายจ่ายตามหมวด">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold">
          จ่ายไปกับอะไร{" "}
          <span className="text-[14px] font-normal text-[var(--text-muted)]">
            · {formatShortMonthLabel(month)}
          </span>
        </h2>
        {activeCategory && (
          <button type="button" onClick={() => onSelectCategory(null)} className="btn btn-text">
            ดูทุกหมวด
          </button>
        )}
      </div>

      <ul>
        {items.map(({ category, amount, share }) => {
          const selected = activeCategory === category;
          const isPending = category === UNCATEGORIZED_FILTER;
          const label = isPending ? UNCATEGORIZED_LABEL : category;
          const percent = Math.round(share * 100);
          const barColor = getCategoryVisual(label).fgVar;
          return (
            <li key={category} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectCategory(selected ? null : category)}
                aria-pressed={selected}
                aria-label={`${label} ${formatNumber(amount)} บาท ${percent}% ดูรายการในหมวดนี้`}
                className={`-ml-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors ${
                  selected ? "bg-[var(--accent-tint)]" : "hover:bg-[var(--bg-hover)]"
                }`}
              >
                <CategoryIconTile category={label} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2 text-[15px]">
                    <span className="truncate font-medium">{label}</span>
                    <span className="shrink-0 font-semibold">
                      {formatNumber(amount)}
                      <span className="ml-2 inline-block w-9 text-right text-[13px] font-normal text-[var(--text-muted)]">
                        {percent > 0 ? `${percent}%` : "<1%"}
                      </span>
                    </span>
                  </span>
                  <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-[var(--bar-track)]">
                    <span
                      className="block h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${Math.max(3, Math.min(100, share * 100))}%`,
                        background: `linear-gradient(90deg, color-mix(in srgb, ${barColor} 68%, transparent) 0%, ${barColor} 100%)`,
                      }}
                    />
                  </span>
                </span>
              </button>
              {isPending && onOpenQuickCategorize && (
                <button
                  type="button"
                  onClick={onOpenQuickCategorize}
                  className="ml-1 inline-flex min-h-11 shrink-0 items-center rounded-xl bg-[var(--warn-tint)] px-3 text-[13px] font-semibold text-[var(--warn)] transition-opacity hover:opacity-90"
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
