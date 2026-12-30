import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import type { DailyBudgetSnapshot, MonthlySummary } from "../types";
import { formatBahtShort, formatCount, getCurrentMonthValue } from "../lib/format";
import { DogMascot } from "./DogMascot";

interface BalanceHeroProps {
  month: string;
  summary: MonthlySummary;
  snapshot: DailyBudgetSnapshot | null;
  /** "today" answers "how much can I still spend", "month" answers "how is the month going". */
  view: "today" | "month";
  loading: boolean;
  loadingBudget: boolean;
  /** The month could not be loaded, so there is no total to show. */
  unavailable: boolean;
  ocrProcessing: boolean;
  onEditBudget: () => void;
  /** Phones run the green to the screen edges and let the list overlap it. */
  fullBleed?: boolean;
  topBar?: ReactNode;
}

function Meter({ used, over, label }: { used: number; over: boolean; label: string }) {
  const percent = Math.max(0, Math.min(100, used));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--hero-track)]"
    >
      <div
        className="h-full rounded-full transition-[width] duration-300 ease-out"
        style={{ width: `${percent}%`, background: over ? "var(--hero-over)" : "var(--action)" }}
      />
    </div>
  );
}

export function BalanceHero({
  month,
  summary,
  snapshot,
  view,
  loading,
  loadingBudget,
  unavailable,
  ocrProcessing,
  onEditBudget,
  fullBleed = false,
  topBar,
}: BalanceHeroProps) {
  const isCurrentMonth = month === getCurrentMonthValue();
  const showToday = view === "today" && isCurrentMonth && (snapshot !== null || loadingBudget);
  const budget = snapshot?.daily_budget ?? null;
  const spentToday = snapshot?.today_expense ?? 0;
  const remaining = budget !== null ? budget - spentToday : null;
  const waiting = loading || (showToday && snapshot === null);

  let headline: string;
  let figure: number | null;
  let isOver = false;
  let detail: ReactNode = null;

  if (showToday && budget !== null && remaining !== null) {
    isOver = remaining < 0;
    headline = isOver ? "วันนี้ใช้เกินไป" : "วันนี้ใช้ได้อีก";
    figure = Math.abs(remaining);
    detail = (
      <>
        <Meter
          used={(spentToday / budget) * 100}
          over={isOver}
          label={`ใช้ไป ${formatBahtShort(spentToday)} จากงบ ${formatBahtShort(budget)}`}
        />
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pr-24">
          <span className="text-[14px] text-[var(--hero-muted)]">
            ใช้ไป <strong className="font-semibold text-[var(--hero-ink)]">{formatBahtShort(spentToday)}</strong>
          </span>
          <button
            type="button"
            onClick={onEditBudget}
            aria-label={`แก้งบต่อวัน ปัจจุบัน ${formatBahtShort(budget)}`}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[var(--hero-raised)] px-3 py-1 text-[13px] font-medium text-[var(--hero-ink)] transition-opacity hover:opacity-90"
          >
            งบ {formatBahtShort(budget)}/วัน
            <Pencil className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
          </button>
        </div>
      </>
    );
  } else if (showToday) {
    headline = "วันนี้ใช้ไป";
    figure = spentToday;
    detail = (
      <button
        type="button"
        onClick={onEditBudget}
        className="btn min-h-11 bg-[var(--hero-raised)] text-[var(--hero-ink)] hover:opacity-90"
      >
        ตั้งงบต่อวัน
      </button>
    );
  } else if (unavailable) {
    headline = "ยังไม่รู้ยอดของเดือนนี้";
    figure = null;
  } else if (view === "month") {
    isOver = summary.balance < 0;
    headline = isOver ? "เดือนนี้ใช้เกินรายรับ" : "เดือนนี้เหลือ";
    figure = Math.abs(summary.balance);
    const spentShare = summary.income > 0 ? (summary.expense / summary.income) * 100 : null;
    detail = (
      <>
        {spentShare !== null && (
          <Meter
            used={spentShare}
            over={isOver}
            label={`จ่ายไป ${Math.round(spentShare)}% ของรายรับ`}
          />
        )}
        <div className={`mt-3 grid grid-cols-2 gap-2 ${fullBleed ? "pr-24" : ""}`}>
          <div className="rounded-xl bg-[var(--hero-raised)] px-3 py-2">
            <p className="text-[12px] text-[var(--hero-muted)]">รายรับ</p>
            <p className="truncate text-[15px] font-semibold text-[var(--hero-ink)]">
              {formatBahtShort(summary.income)}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--hero-raised)] px-3 py-2">
            <p className="text-[12px] text-[var(--hero-muted)]">
              รายจ่าย{spentShare !== null ? ` (${Math.round(spentShare)}%)` : ""}
            </p>
            <p className="truncate text-[15px] font-semibold text-[var(--hero-ink)]">
              {formatBahtShort(summary.expense)}
            </p>
          </div>
        </div>
      </>
    );
  } else {
    headline = "ใช้ไปทั้งเดือน";
    figure = summary.expense;
    detail = (
      <p className="pr-24 text-[15px] text-[var(--hero-muted)]">
        {summary.income > 0
          ? `รับ ${formatBahtShort(summary.income)} · ${summary.balance < 0 ? "ใช้เกิน" : "เหลือ"} ${formatBahtShort(Math.abs(summary.balance))}`
          : `จดไว้ ${formatCount(summary.count)} รายการ`}
      </p>
    );
  }

  const mood = ocrProcessing ? "sniffing" : isOver || unavailable ? "worried" : summary.count === 0 ? "sleepy" : "happy";
  const showMonthLine = showToday && !waiting && !unavailable && fullBleed;

  return (
    <section
      aria-label="สรุปยอดเงิน"
      aria-busy={waiting}
      className={`on-hero relative bg-[var(--hero)] text-[var(--hero-ink)] ${
        fullBleed ? "px-5 pt-[env(safe-area-inset-top)] pb-12" : "overflow-hidden rounded-3xl p-5 pb-6"
      }`}
    >
      {topBar}

      <div className={fullBleed ? "pt-3" : ""}>
        <p className="text-[14px] font-medium text-[var(--hero-muted)]">{headline}</p>
        {waiting ? (
          <div className="mt-2 mb-4 h-10 w-44 animate-pulse rounded-xl bg-[var(--hero-raised)]" />
        ) : (
          <p
            className={`mb-3 text-[40px] leading-[1.15] font-bold tracking-tight break-words ${
              isOver ? "text-[var(--hero-over)]" : ""
            }`}
          >
            {figure === null ? "฿ –" : formatBahtShort(figure)}
          </p>
        )}
        <div className={waiting ? "invisible" : ""}>{detail}</div>
      </div>

      {showMonthLine && (
        <p className="mt-2.5 pr-24 text-[14px] text-[var(--hero-muted)]">
          ทั้งเดือนใช้ไป <strong className="font-semibold text-[var(--hero-ink)]">{formatBahtShort(summary.expense)}</strong>
        </p>
      )}

      <DogMascot
        mood={mood}
        size={fullBleed ? 84 : 78}
        peeking
        className={`pointer-events-none absolute ${fullBleed ? "right-5 bottom-[20px]" : "right-4 bottom-0"}`}
      />
    </section>
  );
}
