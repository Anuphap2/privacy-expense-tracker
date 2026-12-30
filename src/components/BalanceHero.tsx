import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import type { DailyBudgetSnapshot, MonthlySummary } from "../types";
import { formatBahtShort, getCurrentMonthValue } from "../lib/format";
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
      className="h-2 w-full overflow-hidden rounded-full bg-[var(--hero-track)]"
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
  // Without budget data (offline, server error) fall back to the month total instead of waiting forever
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
        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="text-[15px] text-[var(--hero-muted)]">
            ใช้ไป {formatBahtShort(spentToday)} จากงบ {formatBahtShort(budget)}
          </p>
          <button type="button" onClick={onEditBudget} aria-label="แก้งบต่อวัน" className="icon-btn -mr-3">
            <Pencil className="h-4 w-4" aria-hidden="true" />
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
        className="btn bg-[var(--hero-raised)] text-[var(--hero-ink)] hover:opacity-90"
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
        <p className={`mt-2 text-[15px] text-[var(--hero-muted)] ${fullBleed ? "pr-24" : ""}`}>
          รับ {formatBahtShort(summary.income)}
          <br />
          จ่าย {formatBahtShort(summary.expense)}
          {spentShare !== null && ` (${Math.round(spentShare)}%)`}
        </p>
      </>
    );
  } else {
    headline = "ใช้ไปทั้งเดือน";
    figure = summary.expense;
    detail = (
      <p className="text-[15px] text-[var(--hero-muted)]">
        {summary.income > 0
          ? `รับ ${formatBahtShort(summary.income)} ${summary.balance < 0 ? "ใช้เกิน" : "เหลือ"} ${formatBahtShort(Math.abs(summary.balance))}`
          : `จดไว้ ${summary.count} รายการ`}
      </p>
    );
  }

  const mood = ocrProcessing ? "sniffing" : isOver || unavailable ? "worried" : summary.count === 0 ? "sleepy" : "happy";
  const showMonthLine = showToday && !waiting && !unavailable;

  return (
    <section
      aria-label="สรุปยอดเงิน"
      aria-busy={waiting}
      className={`on-hero relative bg-[var(--hero)] text-[var(--hero-ink)] ${
        fullBleed ? "px-5 pt-[env(safe-area-inset-top)] pb-12" : "overflow-hidden rounded-3xl p-5"
      }`}
    >
      {topBar}

      <div className={fullBleed ? "pt-3" : ""}>
        <p className="text-[15px] font-medium text-[var(--hero-muted)]">{headline}</p>
        {waiting ? (
          <div className="mt-2 mb-4 h-9 w-40 animate-pulse rounded-lg bg-[var(--hero-raised)]" />
        ) : (
          <p
            className={`mb-3 text-[40px] leading-[1.2] font-bold tracking-tight break-words ${
              isOver ? "text-[var(--hero-over)]" : ""
            }`}
          >
            {figure === null ? "฿ –" : formatBahtShort(figure)}
          </p>
        )}
        <div className={waiting ? "invisible" : ""}>{detail}</div>
      </div>

      {showMonthLine && (
        <p className={`mt-2 text-[15px] text-[var(--hero-muted)] pr-24`}>
          ทั้งเดือนใช้ไป {formatBahtShort(summary.expense)}
        </p>
      )}

      <DogMascot
        mood={mood}
        size={fullBleed ? 84 : 72}
        peeking
        className={`pointer-events-none absolute ${fullBleed ? "right-5 bottom-[21px]" : "right-5 -bottom-1"}`}
      />
    </section>
  );
}
