import { useMemo } from "react";
import type { Transaction } from "../types";
import { formatBaht } from "../lib/format";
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
  const breakdown = useMemo(() => {
    const totals = new Map<string, number>();
    let sum = 0;
    for (const tx of transactions) {
      if (tx.type !== "expense") continue;
      const cat = tx.category || "ทั่วไป";
      totals.set(cat, (totals.get(cat) ?? 0) + tx.amount);
      sum += tx.amount;
    }
    const items = Array.from(totals.entries())
      .map(([category, amount]) => ({
        category,
        amount,
        pct: sum > 0 ? Math.round((amount / sum) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
    return { items, totalExpense: sum };
  }, [transactions]);

  if (breakdown.items.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="รายจ่ายตามหมวดหมู่"
      className="cozy-card rounded-2xl p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold text-[var(--text-muted)]">รายจ่ายตามหมวด</h2>
        {activeCategory && (
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className="min-h-[36px] rounded-lg px-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-tint)]"
          >
            ล้างตัวกรอง
          </button>
        )}
      </div>

      <div className="mt-3 space-y-1.5">
        {breakdown.items.map((item) => {
          const selected = activeCategory === item.category;
          return (
            <button
              key={item.category}
              type="button"
              onClick={() => onSelectCategory(selected ? null : item.category)}
              aria-pressed={selected}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors ${
                selected
                  ? "bg-[var(--accent-tint)]"
                  : "hover:bg-[var(--bg-hover)]"
              }`}
            >
              <CategoryIconTile category={item.category} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-[var(--text-ink)]">
                    {item.category}
                  </span>
                  <span className="tabular-nums shrink-0 font-semibold text-[var(--text-ink)]">
                    {formatBaht(item.amount)}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bar-track)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${Math.max(4, item.pct)}%` }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
