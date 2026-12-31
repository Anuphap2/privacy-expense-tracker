import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Pencil, Sparkles } from "lucide-react";
import type { DailyBudgetSnapshot, MonthlySummary } from "../types";
import { formatBahtShort, formatCount, formatNumber, getCurrentMonthValue } from "../lib/format";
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
  onOpenSummary?: () => void;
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
      className="h-2 w-full overflow-hidden rounded-full bg-[var(--hero-track)] ring-1 ring-white/10"
    >
      <div
        className="h-full rounded-full transition-[width] duration-300 ease-out"
        style={{ width: `${percent}%`, background: over ? "var(--meter-over)" : "var(--meter-fill)" }}
      />
    </div>
  );
}

function HeroFigure({ amount, isOver }: { amount: number | null; isOver: boolean }) {
  if (amount === null) {
    return (
      <p className="mb-3 text-[clamp(2rem,8.5vw,2.75rem)] leading-[1.08] font-extrabold tracking-[-0.03em] whitespace-nowrap">
        ฿ –
      </p>
    );
  }
  return (
    <p
      title={formatBahtShort(amount)}
      className={`mb-3 flex items-baseline gap-1 text-[clamp(2rem,8.5vw,2.75rem)] leading-[1.08] font-extrabold tracking-[-0.03em] whitespace-nowrap ${
        isOver ? "text-[var(--hero-over)]" : ""
      }`}
    >
      <span className="text-[0.58em] font-semibold opacity-75">฿</span>
      <span>{formatNumber(amount)}</span>
    </p>
  );
}

function buildDogQuip(params: {
  budget: number | null;
  monthlyBudget: number | null;
  safeDaily: number | null;
  spentToday: number;
  remaining: number | null;
  summary: MonthlySummary;
  unavailable: boolean;
  ocrProcessing: boolean;
}): string {
  const { budget, monthlyBudget, safeDaily, spentToday, remaining, summary, unavailable, ocrProcessing } = params;
  if (ocrProcessing) return "กำลังดมสลิปให้อยู่ รอแป๊บนะ!";
  if (unavailable) return "ต่อเน็ตแป๊บนะ เดี๋ยวช่วยดูยอดให้";
  if (budget !== null && remaining !== null) {
    if (remaining < 0) return `วันนี้เกินงบไป ${formatBahtShort(Math.abs(remaining))} พรุ่งนี้ค่อยเบาลงนะ`;
    if (spentToday === 0) return `วันนี้ยังไม่เสียสักบาท งบยังอยู่ครบ ${formatBahtShort(budget)}!`;
    if (remaining >= budget * 0.5) return `วันนี้คุมงบดีมาก ยังเหลืออีก ${formatBahtShort(remaining)}`;
    return `วันนี้ใช้ได้อีก ${formatBahtShort(remaining)} กำลังพอดีเลย`;
  }
  if (monthlyBudget !== null && safeDaily !== null) {
    return `ตามงบเดือนนี้ ใช้ได้เฉลี่ยวันละ ${formatBahtShort(safeDaily)} นะ`;
  }
  if (summary.count === 0) return "ส่งสลิปมาได้เลย เดี๋ยวช่วยจดให้เอง";
  if (summary.balance < 0) return "เดือนนี้จ่ายเกินรายรับนิดหน่อย ลองดูสรุปหมวดกัน";
  return `เดือนนี้จดไปแล้ว ${formatCount(summary.count)} รายการ เก่งมาก!`;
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
  onOpenSummary,
  fullBleed = false,
  topBar,
}: BalanceHeroProps) {
  const [quip, setQuip] = useState<string | null>(null);
  const quipTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (quipTimerRef.current !== null) window.clearTimeout(quipTimerRef.current);
    };
  }, []);

  const isCurrentMonth = month === getCurrentMonthValue();
  const showToday = view === "today" && isCurrentMonth && (snapshot !== null || loadingBudget);
  const budget = snapshot?.daily_budget ?? null;
  const monthlyBudget = snapshot?.monthly_budget ?? null;
  const remainingMonth = snapshot?.remaining_month ?? null;
  const safeDaily = snapshot?.safe_daily_spend ?? null;
  const daysRemaining = snapshot?.days_remaining_in_month ?? null;
  const spentToday = snapshot?.today_expense ?? 0;
  const remaining = budget !== null ? budget - spentToday : null;
  const waiting = loading || (showToday && snapshot === null);

  function handlePetDog() {
    const next = buildDogQuip({
      budget,
      monthlyBudget,
      safeDaily,
      spentToday,
      remaining,
      summary,
      unavailable,
      ocrProcessing,
    });
    setQuip((current) => (current ? null : next));
    if (quipTimerRef.current !== null) window.clearTimeout(quipTimerRef.current);
    quipTimerRef.current = window.setTimeout(() => {
      setQuip(null);
      quipTimerRef.current = null;
    }, 3800);
  }

  let headline: string;
  let figure: number | null;
  let isOver = false;
  let detail: ReactNode = null;

  if (showToday && budget !== null && remaining !== null) {
    isOver = remaining < 0;
    headline = isOver ? "วันนี้ใช้เกินงบไป" : "วันนี้ใช้ได้อีก";
    figure = Math.abs(remaining);
    detail = (
      <>
        <Meter
          used={(spentToday / budget) * 100}
          over={isOver}
          label={`ใช้ไป ${formatBahtShort(spentToday)} จากงบ ${formatBahtShort(budget)}`}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2 pr-20">
          <span className="text-[13.5px] text-[var(--hero-muted)]">
            ใช้ไป <strong className="font-semibold text-[var(--hero-ink)]">{formatBahtShort(spentToday)}</strong>
          </span>
          <button
            type="button"
            onClick={onEditBudget}
            aria-label={`แก้งบประมาณ ปัจจุบัน ${formatBahtShort(budget)} ต่อวัน`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--hero-border)] bg-[var(--hero-raised)] px-3 text-[12.5px] font-semibold text-[var(--hero-ink)] transition-opacity hover:opacity-90 active:scale-95"
          >
            งบ {formatBahtShort(budget)}/วัน
            <Pencil className="h-3 w-3 opacity-80" aria-hidden="true" />
          </button>
          {monthlyBudget !== null && safeDaily !== null && (
            <span className="inline-flex min-h-8 items-center gap-1 rounded-full bg-black/20 px-2.5 text-[12px] font-medium text-[var(--hero-muted)]">
              <Sparkles className="h-3 w-3 text-[#FBC07B]" aria-hidden="true" />
              เดือนนี้เหลือเฉลี่ย {formatBahtShort(safeDaily)}/วัน
            </span>
          )}
        </div>
      </>
    );
  } else if (showToday && monthlyBudget !== null && remainingMonth !== null) {
    isOver = remainingMonth < 0;
    headline = isOver ? "เดือนนี้เกินงบไป" : "งบเดือนนี้เหลือ";
    figure = Math.abs(remainingMonth);
    const monthSpent = snapshot?.month_expense ?? summary.expense;
    detail = (
      <>
        <Meter
          used={(monthSpent / monthlyBudget) * 100}
          over={isOver}
          label={`ใช้ไป ${formatBahtShort(monthSpent)} จากงบเดือน ${formatBahtShort(monthlyBudget)}`}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2 pr-20">
          {safeDaily !== null && daysRemaining !== null && !isOver && (
            <span className="inline-flex min-h-8 items-center gap-1 rounded-full bg-black/20 px-2.5 text-[12.5px] font-medium text-[var(--hero-ink)]">
              <Sparkles className="h-3.5 w-3.5 text-[#FBC07B]" aria-hidden="true" />
              ใช้ได้ {formatBahtShort(safeDaily)}/วัน ({daysRemaining} วัน)
            </span>
          )}
          <button
            type="button"
            onClick={onEditBudget}
            aria-label="แก้ไขงบประมาณ"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--hero-border)] bg-[var(--hero-raised)] px-3 text-[12.5px] font-semibold text-[var(--hero-ink)] transition-opacity hover:opacity-90 active:scale-95"
          >
            งบ {formatBahtShort(monthlyBudget)}/เดือน
            <Pencil className="h-3 w-3 opacity-80" aria-hidden="true" />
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
        className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--hero-border)] bg-[var(--hero-raised)] px-4 text-[13.5px] font-semibold text-[var(--hero-ink)] transition-opacity hover:opacity-90 active:scale-95"
      >
        <Sparkles className="h-3.5 w-3.5 text-[#FBC07B]" aria-hidden="true" />
        ตั้งงบรายวัน / รายเดือน
      </button>
    );
  } else if (unavailable) {
    headline = "โหลดยอดเดือนนี้ไม่ได้";
    figure = null;
  } else if (view === "month") {
    isOver = summary.balance < 0;
    headline = isOver ? "เดือนนี้ใช้เกินรายรับ" : "คงเหลือเดือนนี้";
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
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <div className="min-w-0 rounded-2xl border border-[var(--hero-border)] bg-[var(--hero-raised)] px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-[12px] text-[var(--hero-muted)]">
              <span className="h-2 w-2 rounded-full bg-[#5EDBA5]" aria-hidden="true" />
              รายรับ
            </p>
            <p
              title={formatBahtShort(summary.income)}
              className="mt-0.5 truncate text-[16px] font-bold tracking-tight text-[var(--hero-ink)]"
            >
              {formatBahtShort(summary.income)}
            </p>
          </div>
          <div className="min-w-0 rounded-2xl border border-[var(--hero-border)] bg-[var(--hero-raised)] px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-[12px] text-[var(--hero-muted)]">
              <span className="h-2 w-2 rounded-full bg-[#F8A456]" aria-hidden="true" />
              รายจ่าย{spentShare !== null ? ` (${Math.round(spentShare)}%)` : ""}
            </p>
            <p
              title={formatBahtShort(summary.expense)}
              className="mt-0.5 truncate text-[16px] font-bold tracking-tight text-[var(--hero-ink)]"
            >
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
      <p className="pr-24 text-[14.5px] text-[var(--hero-muted)]">
        {summary.income > 0
          ? `รับ ${formatBahtShort(summary.income)} · ${summary.balance < 0 ? "ใช้เกิน" : "เหลือ"} ${formatBahtShort(Math.abs(summary.balance))}`
          : `จดไว้ ${formatCount(summary.count)} รายการ`}
      </p>
    );
  }

  const isProud =
    showToday && budget !== null && remaining !== null && remaining >= budget * 0.5 && spentToday > 0;
  const mood = ocrProcessing
    ? "sniffing"
    : isOver || unavailable
      ? "worried"
      : summary.count === 0
        ? "sleepy"
        : isProud
          ? "proud"
          : "happy";

  const showMonthLine = showToday && !waiting && !unavailable && fullBleed;
  const isMonthMobileHero = fullBleed && view === "month";

  return (
    <section
      aria-label="สรุปยอดเงิน"
      aria-busy={waiting}
      className={`on-hero hero-surface relative text-[var(--hero-ink)] ${
        fullBleed
          ? isMonthMobileHero
            ? "px-5 pt-[env(safe-area-inset-top)] pb-11"
            : "px-5 pt-[env(safe-area-inset-top)] pb-13"
          : "overflow-hidden rounded-[26px] p-6 shadow-[0_18px_36px_-16px_rgba(7,38,27,0.52)]"
      }`}
    >
      {topBar}

      <div className={fullBleed ? "pt-3" : ""}>
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium tracking-wide text-[var(--hero-muted)]">{headline}</p>
            {waiting ? (
              <div className="mt-2 mb-3 h-11 w-44 animate-pulse rounded-2xl bg-[var(--hero-raised)]" />
            ) : (
              <HeroFigure amount={figure} isOver={isOver} />
            )}
          </div>
          {isMonthMobileHero && (
            <button
              type="button"
              onClick={handlePetDog}
              aria-label="แตะน้องหมาเพื่อดูข้อความทักทาย"
              className="mb-1 shrink-0 rounded-2xl transition-transform active:scale-95"
            >
              <DogMascot mood={mood} size={74} peeking />
            </button>
          )}
        </div>
        <div className={waiting ? "invisible" : ""}>{detail}</div>
      </div>

      {showMonthLine &&
        (onOpenSummary ? (
          <button
            type="button"
            onClick={onOpenSummary}
            className="mt-2 -ml-2 inline-flex min-h-10 items-center gap-1 rounded-xl px-2 pr-24 text-[13.5px] text-[var(--hero-muted)] transition-opacity hover:opacity-90"
          >
            <span>
              ทั้งเดือนใช้ไป{" "}
              <strong className="font-semibold text-[var(--hero-ink)]">{formatBahtShort(summary.expense)}</strong>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
          </button>
        ) : (
          <p className="mt-2.5 pr-24 text-[13.5px] text-[var(--hero-muted)]">
            ทั้งเดือนใช้ไป{" "}
            <strong className="font-semibold text-[var(--hero-ink)]">{formatBahtShort(summary.expense)}</strong>
          </p>
        ))}

      {quip && (
        <div
          role="status"
          aria-live="polite"
          className="mt-2.5 inline-flex max-w-full items-center rounded-2xl border border-[var(--hero-border)] bg-[var(--hero-raised)] px-3.5 py-2 text-[13px] font-medium text-[var(--hero-ink)]"
        >
          {quip}
        </div>
      )}

      {!isMonthMobileHero && (
        <button
          type="button"
          onClick={handlePetDog}
          aria-label="แตะน้องหมาเพื่อดูข้อความทักทาย"
          className={`absolute rounded-2xl transition-transform active:scale-95 ${
            fullBleed ? "right-4 bottom-[22px]" : "right-4 bottom-0"
          }`}
        >
          <DogMascot mood={mood} size={fullBleed ? 84 : 78} peeking />
        </button>
      )}
    </section>
  );
}
