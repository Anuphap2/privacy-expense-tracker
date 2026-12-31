import { memo, useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, TrendingDown, TrendingUp } from "lucide-react";
import { isTransferTransaction, type AnalyticsResponse, type Transaction } from "../types";
import { formatBahtShort, formatCount, formatMonthLabel, formatNumber, getDisplayName } from "../lib/format";

interface SpendingChartsProps {
  analytics: AnalyticsResponse | null;
  transactions?: Transaction[];
  loading: boolean;
  dailyBudget: number | null;
  selectedYear: number;
  selectedMonth: string;
  onChangeYear: (year: number) => void;
  onSelectMonth: (month: string) => void;
}

interface PlotColumn {
  key: string;
  axisLabel: string;
  bars: Array<{ value: number; color: string }>;
}

const PLOT_HEIGHT = 152;
const GENERIC_MERCHANT_REGEX =
  /^(?:สลิป(?:\s+.+)?|แจ้งเตือน(?:\s+.+)?|เงินเข้า(?:\s*\([^)]+\))?|โอนเงิน(?:สำเร็จ)?)$/i;

/** Rounds the top of the axis up to 1, 2 or 5 × 10ⁿ so both gridlines land on readable numbers. */
export function niceAxisMax(value: number): number {
  if (value <= 0) return 100;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 10].find((candidate) => candidate * magnitude >= value) ?? 10;
  return Math.max(step * magnitude, 100);
}

export function formatAxisTick(value: number, max: number): string {
  if (value === 0) return "0";
  if (max < 10_000) return value.toLocaleString("en-US");
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  const k = value / 1_000;
  return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
}

interface BarPlotProps {
  label: string;
  columns: PlotColumn[];
  max: number;
  activeIndex: number | null;
  /** Draws a dashed line, e.g. the daily budget. Named in the legend so it never covers a bar. */
  reference?: number | null;
  onActive: (index: number) => void;
  onCommit?: (index: number) => void;
}

function BarPlot({ label, columns, max, activeIndex, reference, onActive, onCommit }: BarPlotProps) {
  const [lastPointerType, setLastPointerType] = useState<string>("mouse");

  const locate = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * columns.length);
    return Math.max(0, Math.min(columns.length - 1, index));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = activeIndex ?? 0;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = current + (event.key === "ArrowRight" ? 1 : -1);
      onActive(Math.max(0, Math.min(columns.length - 1, next)));
    } else if (event.key === "Enter" && onCommit) {
      event.preventDefault();
      onCommit(current);
    }
  };

  return (
    <div className="flex gap-2 pt-2">
      <div
        className="relative w-11 shrink-0 text-right text-[11.5px] leading-none font-medium text-[var(--text-faint)]"
        style={{ height: PLOT_HEIGHT }}
        aria-hidden="true"
      >
        {[1, 0.5, 0].map((ratio) => (
          <span
            key={ratio}
            className="absolute right-0 -translate-y-1/2"
            style={{ top: (1 - ratio) * PLOT_HEIGHT }}
          >
            {formatAxisTick(max * ratio, max)}
          </span>
        ))}
      </div>

      <div className="min-w-0 flex-1">
        <div
          role="group"
          tabIndex={0}
          aria-label={`${label} ใช้ปุ่มลูกศรซ้ายขวาเพื่อดูทีละช่อง`}
          onPointerMove={(event) => event.pointerType === "mouse" && onActive(locate(event))}
          onPointerDown={(event) => {
            setLastPointerType(event.pointerType);
            onActive(locate(event));
          }}
          onClick={() => {
            // Touch taps preview the month first; mouse clicks commit right away.
            if (lastPointerType === "mouse" && activeIndex !== null) {
              onCommit?.(activeIndex);
            }
          }}
          onKeyDown={handleKeyDown}
          className="relative cursor-pointer touch-pan-y rounded-lg"
          style={{ height: PLOT_HEIGHT }}
        >
          {[0, 0.5, 1].map((ratio) => (
            <div
              key={ratio}
              className="absolute inset-x-0 h-px bg-[var(--chart-grid)]"
              style={{ top: ratio * PLOT_HEIGHT }}
            />
          ))}
          <div className="absolute inset-0 flex">
            {columns.map((column, index) => (
              <div
                key={column.key}
                className={`flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] rounded-t-md transition-colors ${
                  column.bars.length > 1 ? "px-[3px]" : "px-[1.5px]"
                } ${index === activeIndex ? "bg-[var(--bg-subtle)]" : ""}`}
              >
                {column.bars.map((bar, barIndex) => (
                  <div
                    key={barIndex}
                    className="relative max-w-5 min-w-0 flex-1 rounded-t-[5px] transition-[height] duration-300 ease-out"
                    style={{
                      height: bar.value > 0 ? Math.max(3, (bar.value / max) * PLOT_HEIGHT) : 0,
                      background: bar.color,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
          {reference !== null && reference !== undefined && (
            <div
              className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-[var(--text-muted)]"
              style={{ top: (1 - reference / max) * PLOT_HEIGHT }}
            />
          )}
        </div>
        <div className="mt-1.5 flex text-center text-[11px] font-medium text-[var(--text-faint)]" aria-hidden="true">
          {columns.map((column) => (
            <span key={column.key} className="min-w-0 flex-1 whitespace-nowrap">
              <span className="relative left-1/2 inline-block -translate-x-1/2">{column.axisLabel}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function LegendKey({ color, children }: { color: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} aria-hidden="true" />
      {children}
    </span>
  );
}

export const SpendingCharts = memo(function SpendingCharts({
  analytics,
  transactions = [],
  loading,
  dailyBudget,
  selectedYear,
  selectedMonth,
  onChangeYear,
  onSelectMonth,
}: SpendingChartsProps) {
  const [mode, setMode] = useState<"month" | "year">("month");
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  // Clear stale bar selection whenever the user navigates to another month or year.
  useEffect(() => {
    setHoveredDay(null);
  }, [selectedMonth]);

  useEffect(() => {
    setHoveredMonth(null);
  }, [selectedYear]);

  const daily = analytics?.daily ?? [];
  const monthly = analytics?.monthly ?? [];

  const biggestDay = useMemo(
    () => daily.reduce((best, day, index) => (day.expense > (daily[best]?.expense ?? 0) ? index : best), 0),
    [daily]
  );
  const activeDay = hoveredDay !== null && hoveredDay < daily.length ? hoveredDay : biggestDay;
  const day = daily[activeDay];

  const { dailyMax, dayColumns, daysOver, activeDaysCount } = useMemo(() => {
    let maxExpense = dailyBudget ?? 0;
    let overCount = 0;
    let spentDays = 0;
    const cols = daily.map((item) => {
      if (item.expense > 0) spentDays += 1;
      if (item.expense > maxExpense) maxExpense = item.expense;
      const isOver = dailyBudget !== null && item.expense > dailyBudget;
      if (isOver) overCount += 1;
      return {
        key: item.date,
        axisLabel: item.day === 1 || item.day % 5 === 0 ? String(item.day) : "",
        bars: [
          {
            value: item.expense,
            color: isOver ? "var(--chart-over-grad)" : "var(--chart-expense-grad)",
          },
        ],
      };
    });
    return {
      dailyMax: niceAxisMax(maxExpense),
      dayColumns: cols,
      daysOver: overCount,
      activeDaysCount: spentDays,
    };
  }, [daily, dailyBudget]);

  const currentMonthIndex = useMemo(
    () => monthly.findIndex((item) => item.month === selectedMonth),
    [monthly, selectedMonth]
  );
  const activeMonth = hoveredMonth ?? (currentMonthIndex >= 0 ? currentMonthIndex : 0);
  const month = monthly[activeMonth];

  const momInsight = useMemo(() => {
    if (currentMonthIndex <= 0) return null;
    const curr = monthly[currentMonthIndex];
    const prev = monthly[currentMonthIndex - 1];
    if (!curr || !prev || prev.expense <= 0) return null;
    const diff = curr.expense - prev.expense;
    const pct = Math.round((diff / prev.expense) * 100);
    return { diff, pct, prevLabel: prev.label };
  }, [monthly, currentMonthIndex]);

  const avgDailyExpense = useMemo(() => {
    const total = analytics?.monthSummary.expense ?? 0;
    if (total <= 0 || activeDaysCount <= 0) return null;
    return Math.round(total / activeDaysCount);
  }, [analytics, activeDaysCount]);

  const topRecipients = useMemo(() => {
    const map = new Map<string, { label: string; amount: number; count: number }>();
    for (const tx of transactions) {
      if (tx.type !== "expense" || isTransferTransaction(tx)) continue;
      const rawNote = tx.note?.trim();
      if (!rawNote || GENERIC_MERCHANT_REGEX.test(rawNote)) continue;
      const label = getDisplayName(rawNote, tx.category);
      const key = label.toLowerCase();
      const prev = map.get(key) ?? { label, amount: 0, count: 0 };
      prev.amount += tx.amount;
      prev.count += 1;
      map.set(key, prev);
    }
    return Array.from(map.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3);
  }, [transactions]);

  const { monthlyMax, monthColumns } = useMemo(() => {
    let maxVal = 0;
    // Always label Jan, Apr, Jul, Oct, and Dec so the year ends cleanly with ธ.ค.
    const cols = monthly.map((item, index) => {
      if (item.income > maxVal) maxVal = item.income;
      if (item.expense > maxVal) maxVal = item.expense;
      return {
        key: item.month,
        axisLabel: index === 0 || index === 3 || index === 6 || index === 9 || index === 11 ? item.label : "",
        bars: [
          { value: item.income, color: "var(--chart-income-grad)" },
          { value: item.expense, color: "var(--chart-expense-grad)" },
        ],
      };
    });
    return { monthlyMax: niceAxisMax(maxVal), monthColumns: cols };
  }, [monthly]);

  return (
    <div className="space-y-4">
      {(momInsight !== null || avgDailyExpense !== null) && (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="day-card px-3.5 py-3">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">เฉลี่ยวันที่ใช้จ่าย</p>
            <p className="mt-1 text-[18px] font-bold tracking-tight text-[var(--text-ink)]">
              {avgDailyExpense !== null ? `${formatBahtShort(avgDailyExpense)}/วัน` : "–"}
            </p>
            {activeDaysCount > 0 && (
              <p className="mt-0.5 text-[11.5px] text-[var(--text-faint)]">
                จาก {formatCount(activeDaysCount)} วันที่มีรายจ่าย
              </p>
            )}
          </div>
          <div className="day-card px-3.5 py-3">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">
              {momInsight ? `เทียบกับ ${momInsight.prevLabel}` : "เทียบเดือนก่อน"}
            </p>
            {momInsight ? (
              <>
                <p
                  className={`mt-1 inline-flex items-center gap-1 text-[18px] font-bold tracking-tight ${
                    momInsight.pct > 0 ? "text-[var(--expense-ink)]" : "text-[var(--income)]"
                  }`}
                >
                  {momInsight.pct > 0 ? (
                    <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  {momInsight.pct > 0 ? `+${momInsight.pct}%` : `${momInsight.pct}%`}
                </p>
                <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-faint)]">
                  {momInsight.diff > 0 ? "เพิ่ม " : "ลดลง "}
                  {formatBahtShort(Math.abs(momInsight.diff))}
                </p>
              </>
            ) : (
              <p className="mt-1 text-[15px] font-medium text-[var(--text-faint)]">ยังไม่มีข้อมูลเทียบ</p>
            )}
          </div>
        </div>
      )}

      <section aria-label="กราฟรายรับรายจ่าย" aria-busy={loading} className="day-card p-4">
        <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
          {mode === "month" ? (
            <h2 className="text-[16.5px] font-bold tracking-tight">จ่ายวันละเท่าไร</h2>
          ) : (
            <div className="-ml-2 flex items-center">
              <button
                type="button"
                aria-label="ปีก่อนหน้า"
                onClick={() => onChangeYear(selectedYear - 1)}
                className="icon-btn"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <h2 className="text-[16.5px] font-bold tracking-tight">ปี {selectedYear + 543}</h2>
              <button
                type="button"
                aria-label="ปีถัดไป"
                onClick={() => onChangeYear(selectedYear + 1)}
                className="icon-btn"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="seg" role="group" aria-label="ช่วงของกราฟ">
            <button type="button" aria-pressed={mode === "month"} onClick={() => setMode("month")}>
              รายวัน
            </button>
            <button type="button" aria-pressed={mode === "year"} onClick={() => setMode("year")}>
              รายปี
            </button>
          </div>
        </div>

        <div className={`transition-opacity ${loading ? "opacity-50" : ""}`}>
          {mode === "month" ? (
            <>
              <p className="mt-1.5 min-h-6 text-[14.5px] text-[var(--text-muted)]" aria-live="polite">
                {day && day.expense > 0 ? (
                  <>
                    วันที่ {day.day} จ่าย{" "}
                    <strong className="font-bold text-[var(--text-ink)]">{formatBahtShort(day.expense)}</strong>
                    {hoveredDay === null && " (มากที่สุด)"}
                  </>
                ) : day && hoveredDay !== null ? (
                  `วันที่ ${day.day} ไม่มีรายจ่าย`
                ) : (
                  `${formatMonthLabel(selectedMonth)} ยังไม่มีรายจ่าย`
                )}
              </p>
              <BarPlot
                label="รายจ่ายรายวัน"
                columns={dayColumns}
                max={dailyMax}
                activeIndex={hoveredDay}
                reference={dailyBudget}
                onActive={setHoveredDay}
              />
              {dailyBudget !== null && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] font-medium text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-4 border-t-[1.5px] border-dashed border-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    งบ {formatBahtShort(dailyBudget)}
                  </span>
                  {daysOver > 0 && <LegendKey color="var(--chart-over)">{`เกินงบ ${daysOver} วัน`}</LegendKey>}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="mt-1.5 flex min-h-8 flex-wrap items-center justify-between gap-2" aria-live="polite">
                <p className="text-[14.5px] text-[var(--text-muted)]">
                  {month && (
                    <>
                      {month.label} รับ{" "}
                      <strong className="font-bold text-[var(--text-ink)]">{formatBahtShort(month.income)}</strong>{" "}
                      จ่าย{" "}
                      <strong className="font-bold text-[var(--text-ink)]">{formatBahtShort(month.expense)}</strong>
                    </>
                  )}
                </p>
                {month && month.month !== selectedMonth && (
                  <button
                    type="button"
                    onClick={() => onSelectMonth(month.month)}
                    className="inline-flex min-h-8 items-center gap-1 rounded-full bg-[var(--accent-tint)] px-3 text-[12.5px] font-semibold text-[var(--accent-ink)]"
                  >
                    เปิด {month.label}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <BarPlot
                label="รายรับรายจ่ายรายเดือน กด Enter เพื่อเปิดเดือนนั้น"
                columns={monthColumns}
                max={monthlyMax}
                activeIndex={activeMonth}
                onActive={setHoveredMonth}
                onCommit={(index) => monthly[index] && onSelectMonth(monthly[index].month)}
              />
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] font-medium text-[var(--text-muted)]">
                <LegendKey color="var(--chart-income)">รายรับ</LegendKey>
                <LegendKey color="var(--chart-expense)">รายจ่าย</LegendKey>
                <span>แตะแท่งเพื่อดูยอดแต่ละเดือน</span>
              </div>
              <details className="group mt-1 text-[14.5px]">
                <summary className="flex min-h-10 list-none items-center gap-1.5 font-semibold text-[var(--accent-text)]">
                  ดูเป็นตาราง
                  <ChevronDown
                    className="h-4 w-4 transition-transform duration-150 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <table className="w-full text-right">
                  <thead className="text-[12.5px] text-[var(--text-muted)]">
                    <tr>
                      <th className="py-1.5 text-left font-medium">เดือน</th>
                      <th className="font-medium">รับ</th>
                      <th className="font-medium">จ่าย</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthly.map((item) => (
                      <tr key={item.month} className="border-t border-[var(--border-hairline)]">
                        <th className="py-1.5 text-left font-normal">{item.label}</th>
                        <td>{formatNumber(item.income)}</td>
                        <td>{formatNumber(item.expense)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          )}
        </div>
      </section>

      {topRecipients.length > 0 && (
        <section aria-label="ร้านหรือผู้รับที่จ่ายมากสุด" className="day-card p-4">
          <h2 className="mb-2.5 text-[15.5px] font-bold tracking-tight">จ่ายมากสุดเดือนนี้</h2>
          <ul className="divide-y divide-[var(--border-hairline)]">
            {topRecipients.map((item, idx) => (
              <li key={item.label} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[12px] font-bold text-[var(--text-muted)]">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-semibold text-[var(--text-ink)]">{item.label}</p>
                    <p className="text-[12px] text-[var(--text-muted)]">{formatCount(item.count)} ครั้ง</p>
                  </div>
                </div>
                <span className="shrink-0 text-[15px] font-bold tracking-tight text-[var(--text-ink)]">
                  {formatBahtShort(item.amount)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
});
