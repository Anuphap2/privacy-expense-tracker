const THAI_CURRENCY = new Intl.NumberFormat("th-TH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const THAI_MONTH_FORMAT = new Intl.DateTimeFormat("th-TH", {
  month: "long",
  year: "numeric",
  timeZone: "Asia/Bangkok",
});

const THAI_SHORT_MONTH_FORMAT = new Intl.DateTimeFormat("th-TH", {
  month: "short",
  year: "2-digit",
  timeZone: "Asia/Bangkok",
});

const THAI_DATE_TIME_FORMAT = new Intl.DateTimeFormat("th-TH", {
  day: "2-digit",
  month: "short",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Bangkok",
});

const THAI_TIME_ONLY_FORMAT = new Intl.DateTimeFormat("th-TH", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Bangkok",
});

const THAI_DAY_HEADER_FORMAT = new Intl.DateTimeFormat("th-TH", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Bangkok",
});

export function formatBaht(amount: number): string {
  return `฿${THAI_CURRENCY.format(amount)}`;
}

/** For large figures: drops the satang when there are none, e.g. ฿183 but ฿183.50. */
export function formatBahtShort(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const absolute = Math.abs(amount);
  return `${sign}฿${Number.isInteger(absolute) ? absolute.toLocaleString("en-US") : THAI_CURRENCY.format(absolute)}`;
}

export function formatNumber(amount: number): string {
  return THAI_CURRENCY.format(amount);
}

export function formatCount(count: number): string {
  return Math.trunc(count).toLocaleString("en-US");
}

/** Picks a readable 1-character avatar initial, skipping Thai leading vowels (เ แ โ ใ ไ). */
export function getAvatarInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "D";
  const withoutLeadingVowel = trimmed.replace(/^[เแโใไ]+/, "");
  return (withoutLeadingVowel || trimmed).slice(0, 1).toUpperCase();
}

/**
 * Formats an amount string while the user types, inserting commas every 3 integer digits
 * and limiting to at most one decimal point with 2 decimal digits (e.g. "12500.5" -> "12,500.5").
 */
export function formatAmountInput(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, "");
  if (!cleaned) return "";

  const dotIndex = cleaned.indexOf(".");
  let intPart = dotIndex >= 0 ? cleaned.slice(0, dotIndex) : cleaned;
  const decPart = dotIndex >= 0 ? cleaned.slice(dotIndex + 1).replace(/\./g, "").slice(0, 2) : null;

  if (intPart.length > 1) {
    intPart = intPart.replace(/^0+(?=\d)/, "");
  }
  if (!intPart && decPart !== null) {
    intPart = "0";
  }

  const intWithCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart !== null ? `${intWithCommas}.${decPart}` : intWithCommas;
}

/** Formats an existing numeric amount for display inside an editable AmountInput. */
export function formatNumberInputFromValue(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  const rounded = Math.round(amount * 100) / 100;
  if (Number.isInteger(rounded)) {
    return rounded.toLocaleString("en-US");
  }
  return THAI_CURRENCY.format(rounded);
}

export function parseAmountInput(formatted: string): number {
  const normalized = formatted.replace(/,/g, "").trim();
  if (!normalized) return Number.NaN;
  return Number.parseFloat(normalized);
}

export function formatTimeOnly(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return THAI_TIME_ONLY_FORMAT.format(date);
}

export function getBangkokDayKey(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "unknown";
  const bkk = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const y = bkk.getUTCFullYear();
  const m = String(bkk.getUTCMonth() + 1).padStart(2, "0");
  const d = String(bkk.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDayGroupLabel(dayKey: string, now: Date = new Date()): string {
  const todayKey = getBangkokDayKey(now.toISOString());
  if (dayKey === todayKey) return "วันนี้";
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if (dayKey === getBangkokDayKey(yesterday.toISOString())) return "เมื่อวาน";
  const date = new Date(`${dayKey}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) return dayKey;
  return THAI_DAY_HEADER_FORMAT.format(date);
}

/** The list already shows who and which direction, so "โอนให้ " in front of every name is noise. */
export function getDisplayName(note: string | null, category: string): string {
  const name = note?.replace(/^(?:โอนให้|รับเงินจาก|จ่ายให้|ชำระให้)\s+/, "").trim();
  return name || category;
}

export function getMonthOfIsoDate(isoString: string): string {
  return getBangkokDayKey(isoString).slice(0, 7);
}

export function getCurrentMonthValue(): string {
  const now = new Date();
  const bangkok = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = bangkok.getUTCFullYear();
  const month = String(bangkok.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function shiftMonthValue(monthValue: string, delta: number): string {
  const [yearStr, monthStr] = monthValue.split("-");
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1 + delta, 1));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function formatMonthLabel(monthValue: string): string {
  const [yearStr, monthStr] = monthValue.split("-");
  const date = new Date(`${yearStr}-${monthStr}-15T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) {
    return monthValue;
  }
  return THAI_MONTH_FORMAT.format(date);
}

export function formatShortMonthLabel(monthValue: string): string {
  const [yearStr, monthStr] = monthValue.split("-");
  const date = new Date(`${yearStr}-${monthStr}-15T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) {
    return monthValue;
  }
  return THAI_SHORT_MONTH_FORMAT.format(date);
}

export function formatTransactionDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return THAI_DATE_TIME_FORMAT.format(date);
}

export function isoToLocalDateTimeInput(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const bangkok = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const y = bangkok.getUTCFullYear();
  const m = String(bangkok.getUTCMonth() + 1).padStart(2, "0");
  const d = String(bangkok.getUTCDate()).padStart(2, "0");
  const hh = String(bangkok.getUTCHours()).padStart(2, "0");
  const mm = String(bangkok.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function localDateTimeInputToIso(inputValue: string): string {
  if (!inputValue) {
    return new Date().toISOString();
  }
  const parsed = new Date(`${inputValue}:00+07:00`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}
