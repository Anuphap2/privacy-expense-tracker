import { useMemo } from "react";
import {
  isUncategorizedExpense,
  UNCATEGORIZED_FILTER,
  UNCATEGORIZED_LABEL,
  type Transaction,
} from "../types";
import { formatNumber } from "../lib/format";
import { CategoryIconTile } from "./CategoryBadge";

interface CategoryBreakdownProps {
  transactions: Transaction[];
  activeCategory: string | null;
  onSelectCategory: (category: string | null) => void;
}

export function CategoryBreakdown({
  transactions,
  activeCategory,
  onSelectCategory,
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
  const largest = items[0].amount;

  return (
    <section aria-label="รายจ่ายตามหมวด">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold">จ่ายไปกับอะไร</h2>
        {activeCategory && (
          <button type="button" onClick={() => onSelectCategory(null)} className="btn btn-text">
            ดูทุกหมวด
          </button>
        )}
      </div>

      <ul>
        {items.map(({ category, amount, share }) => {
          const selected = activeCategory === category;
          const label = category === UNCATEGORIZED_FILTER ? UNCATEGORIZED_LABEL : category;
          const percent = Math.round(share * 100);
          return (
            <li key={category}>
              <button
                type="button"
                onClick={() => onSelectCategory(selected ? null : category)}
                aria-pressed={selected}
                aria-label={`${label} ${formatNumber(amount)} บาท ${percent}% ดูรายการในหมวดนี้`}
                className={`-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors ${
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
                      className="block h-full rounded-full bg-[var(--chart-expense)]"
                      style={{ width: `${Math.max(2, (amount / largest) * 100)}%` }}
                    />
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
