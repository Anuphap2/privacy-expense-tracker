import type { MonthlySummary } from "../types";
import { formatBaht, formatNumber } from "../lib/format";
import { DogMascot } from "./DogMascot";

interface BalanceHeroProps {
  summary: MonthlySummary;
  ocrProcessing: boolean;
  compact?: boolean;
}

export function BalanceHero({ summary, ocrProcessing, compact = false }: BalanceHeroProps) {
  const isOverBudget = summary.balance < 0;
  const hasIncome = summary.income > 0;
  const spentPct = hasIncome ? Math.round((summary.expense / summary.income) * 100) : 0;
  const overPct = hasIncome && summary.expense > summary.income ? Math.max(1, spentPct - 100) : 0;

  const mascotMood = ocrProcessing
    ? "sniffing"
    : isOverBudget
      ? "worried"
      : summary.balance > 0 && hasIncome
        ? "proud"
        : "happy";

  const balanceDisplay = isOverBudget
    ? `-${formatBaht(Math.abs(summary.balance))}`
    : formatBaht(summary.balance);

  const mascotCaption = ocrProcessing
    ? "กำลังอ่านสลิปในเครื่องให้อยู่นะ..."
    : summary.count === 0
      ? "เดือนนี้ยังว่าง ส่งสลิปให้น้องหมาช่วยจดได้เลย"
      : overPct > 0
        ? `จ่ายเกินรายรับอยู่ ${overPct}% ค่อยๆ เบามือหน่อยนะ`
        : hasIncome
          ? `เหลือเก็บ ${100 - Math.min(100, spentPct)}% ของรายรับ เก่งมาก!`
          : `จดไปแล้ว ${summary.count} รายการในเดือนนี้`;

  // Split bar cleanly at the 100% income line when over-budget
  const baseIncomeWidthPct = overPct > 0 ? Math.max(20, Math.round((100 / spentPct) * 100)) : 0;
  const overflowWidthPct = overPct > 0 ? 100 - baseIncomeWidthPct : 0;

  return (
    <section
      aria-label="สรุปยอดคงเหลือเดือนนี้"
      className={compact ? "space-y-3" : "cozy-card space-y-3.5 rounded-2xl p-5"}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[var(--text-muted)]">คงเหลือ</p>
          <p
            className={`tabular-nums mt-0.5 text-[30px] leading-tight font-extrabold tracking-tight sm:text-[32px] ${
              isOverBudget ? "text-[var(--expense-over)]" : "text-[var(--text-ink)]"
            }`}
          >
            {balanceDisplay}
          </p>
          <div className="tabular-nums mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold">
            <span className="text-[var(--income)]">รับ {formatNumber(summary.income)}</span>
            <span className="text-[var(--text-muted)]">จ่าย {formatNumber(summary.expense)}</span>
          </div>
        </div>

        <DogMascot mood={mascotMood} size={compact ? 58 : 64} className="shrink-0" />
      </div>

      {/* Accurate spending-of-income bar (never shows misleading 53%/47% when over 100%) */}
      {hasIncome ? (
        <div className="space-y-1.5">
          {overPct > 0 ? (
            <>
              <div
                className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bar-track)]"
                role="progressbar"
                aria-label={`ใช้ไป ${spentPct}% ของรายรับ (เกินรายรับ ${overPct}%)`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={100}
              >
                <div
                  className="h-full bg-[var(--text-ink)] opacity-75 transition-[width] duration-300"
                  style={{ width: `${baseIncomeWidthPct}%` }}
                />
                <div className="h-full w-0.5 shrink-0 bg-[var(--bg-surface)]" />
                <div
                  className="h-full bg-[var(--expense-over)] transition-[width] duration-300"
                  style={{ width: `${overflowWidthPct}%` }}
                />
              </div>
              <div className="tabular-nums flex items-center justify-between text-xs font-semibold">
                <span className="text-[var(--expense-over)]">เกินรายรับ {overPct}%</span>
                <span className="text-[var(--text-muted)]">ใช้ไป {spentPct}% ของรายรับ</span>
              </div>
            </>
          ) : (
            <>
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bar-track)]"
                role="progressbar"
                aria-label={`ใช้ไป ${spentPct}% ของรายรับ`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, spentPct)}
              >
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                  style={{ width: `${Math.min(100, spentPct)}%` }}
                />
              </div>
              <div className="tabular-nums flex items-center justify-between text-xs font-semibold">
                <span className="text-[var(--accent-ink)]">ใช้ไป {spentPct}% ของรายรับ</span>
                <span className="text-[var(--text-muted)]">เหลือเก็บ {100 - spentPct}%</span>
              </div>
            </>
          )}
        </div>
      ) : (
        <p className="text-xs font-medium text-[var(--text-muted)]">{mascotCaption}</p>
      )}

      {hasIncome && !compact && (
        <p className="rounded-xl border border-[var(--border-bubble)] bg-[var(--bg-bubble)] px-3 py-2 text-xs font-medium text-[var(--text-ink)]">
          {mascotCaption}
        </p>
      )}
    </section>
  );
}
