const THAI_DIGITS: Record<string, string> = {
  "๐": "0",
  "๑": "1",
  "๒": "2",
  "๓": "3",
  "๔": "4",
  "๕": "5",
  "๖": "6",
  "๗": "7",
  "๘": "8",
  "๙": "9",
};

const THAI_MONTHS: Array<{ pattern: string; month: number }> = [
  { pattern: "มกราคม", month: 1 },
  { pattern: "กุมภาพันธ์", month: 2 },
  { pattern: "มีนาคม", month: 3 },
  { pattern: "เมษายน", month: 4 },
  { pattern: "พฤษภาคม", month: 5 },
  { pattern: "มิถุนายน", month: 6 },
  { pattern: "กรกฎาคม", month: 7 },
  { pattern: "สิงหาคม", month: 8 },
  { pattern: "กันยายน", month: 9 },
  { pattern: "ตุลาคม", month: 10 },
  { pattern: "พฤศจิกายน", month: 11 },
  { pattern: "ธันวาคม", month: 12 },
  { pattern: "ม\\.?ค\\.?", month: 1 },
  { pattern: "ก\\.?พ\\.?", month: 2 },
  { pattern: "มี\\.?ค\\.?", month: 3 },
  { pattern: "เม\\.?ย\\.?", month: 4 },
  { pattern: "พ\\.?ค\\.?", month: 5 },
  { pattern: "มิ\\.?ย\\.?", month: 6 },
  { pattern: "ก\\.?ค\\.?", month: 7 },
  { pattern: "ส\\.?ค\\.?", month: 8 },
  { pattern: "ก\\.?ย\\.?", month: 9 },
  { pattern: "ต\\.?ค\\.?", month: 10 },
  { pattern: "พ\\.?ย\\.?", month: 11 },
  { pattern: "ธ\\.?ค\\.?", month: 12 },
];

const ENGLISH_MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function normalizeOcrText(raw: string): string {
  return raw
    .replace(/[๐-๙]/g, (digit) => THAI_DIGITS[digit] ?? digit)
    // Tesseract writes สระอำ as two characters (นํ้า, จํานวน); fold them into the usual spelling.
    .replace(/ํ([่-๋]?)า/g, "$1ำ")
    .replace(/([่-๋])ํา/g, "$1ำ")
    .replace(/\r\n?/g, "\n")
    .replace(/(\d)\s*,\s*(\d{3})/g, "$1,$2")
    .replace(/(\d)\s*\.\s*(\d{2})\b/g, "$1.$2")
    .replace(/\b(\d{1,3})\.(\d{3}\.\d{2})\b/g, "$1,$2");
}

function parseNumericAmount(value: string): number | null {
  const cleaned = value.replace(/,/g, "").trim();
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100_000_000) {
    return null;
  }
  return Math.round(parsed * 100) / 100;
}

const FEE_LINE_REGEX = /(?:ค่าธรรมเนียม|fee|ธรรมเนียม)/i;

export function extractAmount(rawText: string): number | null {
  const normalized = normalizeOcrText(rawText);
  const lines = normalized
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  // 1. Highest priority: explicitly labeled amount lines (excluding fee lines)
  const labeledRegex =
    /(?:จำนวน(?:เงิน)?|ยอด(?:เงิน|โอน|ชำระ|สุทธิ)?|amount|total)\s*[:.-]?\s*(?:THB|฿)?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})|[0-9]+(?:\.[0-9]{1,2}))/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (FEE_LINE_REGEX.test(line)) {
      continue;
    }

    const match = line.match(labeledRegex);
    if (match?.[1]) {
      const amount = parseNumericAmount(match[1]);
      if (amount !== null) {
        return amount;
      }
    }

    // Label on this line, value on the immediate next line
    if (/(?:จำนวน(?:เงิน)?|ยอด(?:เงิน|โอน|ชำระ)?|amount)\s*[:.-]?$/i.test(line) && lines[i + 1]) {
      const nextLine = lines[i + 1];
      if (!FEE_LINE_REGEX.test(nextLine)) {
        const nextMatch = nextLine.match(
          /(?:THB|฿)?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})|[0-9]+(?:\.[0-9]{1,2}))/i
        );
        if (nextMatch?.[1]) {
          const amount = parseNumericAmount(nextMatch[1]);
          if (amount !== null) {
            return amount;
          }
        }
      }
    }
  }

  // 2. Currency-tagged amounts (บาท / THB / ฿) on non-fee lines
  const currencySuffixRegex =
    /([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})|[0-9]+\.[0-9]{2})\s*(?:บาท|บ\.|THB|฿)/i;
  const currencyPrefixRegex =
    /(?:THB|฿)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})|[0-9]+\.[0-9]{2})/i;

  for (const line of lines) {
    if (FEE_LINE_REGEX.test(line)) {
      continue;
    }
    const suffixMatch = line.match(currencySuffixRegex);
    if (suffixMatch?.[1]) {
      const amount = parseNumericAmount(suffixMatch[1]);
      if (amount !== null) {
        return amount;
      }
    }
    const prefixMatch = line.match(currencyPrefixRegex);
    if (prefixMatch?.[1]) {
      const amount = parseNumericAmount(prefixMatch[1]);
      if (amount !== null) {
        return amount;
      }
    }
  }

  // 3. Fallback: decimal currency-like token on non-fee lines
  const decimalRegex = /\b([0-9]{1,3}(?:,[0-9]{3})*\.[0-9]{2}|[0-9]+\.[0-9]{2})\b/g;
  for (const line of lines) {
    if (FEE_LINE_REGEX.test(line)) {
      continue;
    }
    const matches = [...line.matchAll(decimalRegex)];
    for (const m of matches) {
      const amount = parseNumericAmount(m[1]);
      if (amount !== null) {
        return amount;
      }
    }
  }

  return null;
}

function toGregorianYear(rawYear: number, assumeBuddhistTwoDigit: boolean): number {
  if (rawYear >= 2400) {
    return rawYear - 543;
  }
  if (rawYear >= 1900) {
    return rawYear;
  }
  if (rawYear < 100) {
    if (assumeBuddhistTwoDigit && rawYear >= 40) {
      return 2500 + rawYear - 543;
    }
    return 2000 + rawYear;
  }
  return rawYear;
}

function buildBangkokIsoDate(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0
): string | null {
  if (
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  const pad = (n: number) => String(n).padStart(2, "0");
  const isoWithOffset = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}+07:00`;
  const parsed = new Date(isoWithOffset);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function extractTimeFromSegment(text: string): { hour: number; minute: number; second: number } {
  const timeMatch = text.match(/\b([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)(?:\s*[:.]\s*([0-5]\d))?\s*(?:น\.|hrs?)?/i);
  if (!timeMatch) {
    return { hour: 0, minute: 0, second: 0 };
  }
  return {
    hour: Number.parseInt(timeMatch[1], 10),
    minute: Number.parseInt(timeMatch[2], 10),
    second: timeMatch[3] ? Number.parseInt(timeMatch[3], 10) : 0,
  };
}

/** Letters the OCR engine commonly mistakes for the first letter of a Thai month abbreviation. */
const MONTH_FIRST_LETTER_LOOKALIKES: Array<{ regex: RegExp; months: number[] }> = [
  { regex: /มี/, months: [3] },
  { regex: /มิ/, months: [6] },
  { regex: /เ/, months: [4] },
  { regex: /[ธฮรB568Ss]$/, months: [12] },
  { regex: /[พผฟฬwWv]$/, months: [5, 11] },
  { regex: /[กถภnf]$/, months: [2, 7, 9] },
  { regex: /[สลa]$/, months: [8] },
  { regex: /[ตดฅm]$/, months: [10] },
  { regex: /[มนuU]$/, months: [1, 3, 4, 6] },
];
const MONTHS_ENDING_KHO = [1, 3, 5, 7, 8, 10, 12];
const MONTHS_ENDING_YO = [4, 6, 9, 11];
const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const DAY_MS = 24 * 60 * 60 * 1000;

function guessMonths(token: string): { months: number[]; firstLetterKnown: boolean } {
  const letters = token.replace(/[\s.,·'"“”:;_*ุู]/g, "");
  const last = letters.slice(-1);
  const first = letters.slice(0, -1);

  let byEnding = ALL_MONTHS;
  if (/[คAศด]/.test(last)) byEnding = MONTHS_ENDING_KHO;
  else if (/[ยuUyผ]/.test(last)) byEnding = MONTHS_ENDING_YO;
  else if (/[พwW]/.test(last)) byEnding = [2];

  const lookalike = MONTH_FIRST_LETTER_LOOKALIKES.find(({ regex }) => regex.test(first));
  const months = lookalike ? lookalike.months.filter((month) => byEnding.includes(month)) : [];
  if (months.length > 0) {
    return { months, firstLetterKnown: true };
  }
  return { months: byEnding, firstLetterKnown: false };
}

/**
 * Small Thai month abbreviations are the least reliable part of a slip ("ธ.ค." comes back as "5.A.").
 * Work out the month from look-alike letters, and use the time the picture was saved to settle ties.
 */
function recoverDateWithGarbledMonth(text: string, savedAt: Date): string | null {
  const regex =
    /(?<!\d)([0-3]?\d)\s*([5-9]?[^\d\s:/\n][^\d:/\n]{0,9}?)\s*(25\d{2}|20\d{2}|\d{2})(?!\d)[\s,.\-–—]*(?:เวลา\s*)?([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)(?!\d)/g;

  for (const match of text.matchAll(regex)) {
    const [, dayText, token, yearText, hourText, minuteText] = match;
    if (!/[ก-๙A-Za-z]/.test(token)) continue;
    const year = toGregorianYear(Number.parseInt(yearText, 10), true);
    if (year < 2015 || year > savedAt.getUTCFullYear() + 1) continue;

    const readings = [{ day: Number.parseInt(dayText, 10), token }];
    // "15.ค." may be day 1 followed by "ธ.ค." whose first letter was read as a digit.
    if (dayText.length === 2 && /^[.\s]/.test(token) && /[568]$/.test(dayText)) {
      readings.push({ day: Number.parseInt(dayText[0], 10), token: dayText[1] + token });
    }

    let best: { iso: string; distance: number } | null = null;
    for (const reading of readings) {
      const { months, firstLetterKnown } = guessMonths(reading.token);
      for (const month of months) {
        const iso = buildBangkokIsoDate(
          year,
          month,
          reading.day,
          Number.parseInt(hourText, 10),
          Number.parseInt(minuteText, 10)
        );
        if (!iso) continue;
        const age = savedAt.getTime() - new Date(iso).getTime();
        // A picture cannot be older than the transfer it shows, so later dates rank last.
        const distance = age < -DAY_MS ? -age + 366 * DAY_MS : Math.abs(age);
        // With nothing but the day to go on, only trust a slip saved right after the transfer.
        if (!firstLetterKnown && months.length === ALL_MONTHS.length && distance > 2 * DAY_MS) continue;
        if (!best || distance < best.distance) best = { iso, distance };
      }
    }
    if (best) return best.iso;
  }
  return null;
}

export function extractTransactionDate(
  rawText: string,
  fallbackNow: Date = new Date()
): { transactionDate: string; dateDetected: boolean } {
  const normalized = normalizeOcrText(rawText);

  // 1. Thai month format: e.g. "30 ธ.ค. 69 14:30 น." or "30 ธันวาคม 2569 - 14:30"
  for (const { pattern, month } of THAI_MONTHS) {
    const regex = new RegExp(
      // The second lookbehind leaves "21 5ธ.ค." (a stray digit stuck to the month) to the recovery step.
      `(?<!\\d)(?<![0-3]\\d[ \\t]+(?=\\d[^\\d\\s]))(\\d{1,2})\\s*${pattern}\\s*(\\d{4}|\\d{2})(?!\\d)(?:[\\s,\\-–—]+([01]?\\d|2[0-3])\\s*[:.]\\s*([0-5]\\d)(?:\\s*[:.]\\s*([0-5]\\d))?)?`,
      "i"
    );
    const match = normalized.match(regex);
    if (match) {
      const day = Number.parseInt(match[1], 10);
      const year = toGregorianYear(Number.parseInt(match[2], 10), true);
      let hour = match[3] ? Number.parseInt(match[3], 10) : 0;
      let minute = match[4] ? Number.parseInt(match[4], 10) : 0;
      let second = match[5] ? Number.parseInt(match[5], 10) : 0;

      if (!match[3]) {
        const nearby = normalized.slice(match.index ?? 0, (match.index ?? 0) + 60);
        const t = extractTimeFromSegment(nearby);
        hour = t.hour;
        minute = t.minute;
        second = t.second;
      }

      const iso = buildBangkokIsoDate(year, month, day, hour, minute, second);
      if (iso) {
        return { transactionDate: iso, dateDetected: true };
      }
    }
  }

  // 2. English month format: e.g. "30 Dec 2026 - 14:30" or "30 Dec 26, 14:30"
  const engRegex =
    /(?<!\d)(\d{1,2})\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*(\d{4}|\d{2})(?!\d)(?:[\s,\-–—]+([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)(?:\s*[:.]\s*([0-5]\d))?)?/i;
  const engMatch = normalized.match(engRegex);
  if (engMatch) {
    const day = Number.parseInt(engMatch[1], 10);
    const monthKey = engMatch[2].toLowerCase().replace(/\.$/, "");
    const month = ENGLISH_MONTHS[monthKey];
    const year = toGregorianYear(Number.parseInt(engMatch[3], 10), false);
    const hour = engMatch[4] ? Number.parseInt(engMatch[4], 10) : 0;
    const minute = engMatch[5] ? Number.parseInt(engMatch[5], 10) : 0;
    const second = engMatch[6] ? Number.parseInt(engMatch[6], 10) : 0;
    if (month) {
      const iso = buildBangkokIsoDate(year, month, day, hour, minute, second);
      if (iso) {
        return { transactionDate: iso, dateDetected: true };
      }
    }
  }

  // 3. Numeric DD/MM/YYYY or DD-MM-YYYY
  const dmyRegex =
    /(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})(?:[\s,\-–—]+([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)(?:\s*[:.]\s*([0-5]\d))?)?/;
  const dmyMatch = normalized.match(dmyRegex);
  if (dmyMatch) {
    const day = Number.parseInt(dmyMatch[1], 10);
    const month = Number.parseInt(dmyMatch[2], 10);
    const rawYear = Number.parseInt(dmyMatch[3], 10);
    const year = toGregorianYear(rawYear, rawYear >= 50 && rawYear <= 99);
    const hour = dmyMatch[4] ? Number.parseInt(dmyMatch[4], 10) : 0;
    const minute = dmyMatch[5] ? Number.parseInt(dmyMatch[5], 10) : 0;
    const second = dmyMatch[6] ? Number.parseInt(dmyMatch[6], 10) : 0;
    const iso = buildBangkokIsoDate(year, month, day, hour, minute, second);
    if (iso) {
      return { transactionDate: iso, dateDetected: true };
    }
  }

  // 4. ISO YYYY-MM-DD
  const ymdRegex =
    /(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})(?:[\sT]+([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)(?:\s*[:.]\s*([0-5]\d))?)?/;
  const ymdMatch = normalized.match(ymdRegex);
  if (ymdMatch) {
    const year = toGregorianYear(Number.parseInt(ymdMatch[1], 10), false);
    const month = Number.parseInt(ymdMatch[2], 10);
    const day = Number.parseInt(ymdMatch[3], 10);
    const hour = ymdMatch[4] ? Number.parseInt(ymdMatch[4], 10) : 0;
    const minute = ymdMatch[5] ? Number.parseInt(ymdMatch[5], 10) : 0;
    const second = ymdMatch[6] ? Number.parseInt(ymdMatch[6], 10) : 0;
    const iso = buildBangkokIsoDate(year, month, day, hour, minute, second);
    if (iso) {
      return { transactionDate: iso, dateDetected: true };
    }
  }

  // 5. Day, year and time are readable but the Thai month is not ("28 5.A. 69 23:59")
  const recovered = recoverDateWithGarbledMonth(normalized, fallbackNow);
  if (recovered) {
    return { transactionDate: recovered, dateDetected: true };
  }

  return {
    transactionDate: fallbackNow.toISOString(),
    dateDetected: false,
  };
}

export function detectBankName(ocrText: string): string | null {
  const rawText = normalizeOcrText(ocrText);
  const lower = rawText.toLowerCase();
  if (lower.includes("k+") || lower.includes("k-plus") || lower.includes("kasikorn") || rawText.includes("กสิกรไทย")) {
    return "K-PLUS";
  }
  if (lower.includes("scb") || rawText.includes("ไทยพาณิชย์")) {
    return "SCB";
  }
  if (lower.includes("krungthai") || lower.includes("ktb") || rawText.includes("กรุงไทย")) {
    return "Krungthai";
  }
  if (lower.includes("bangkok bank") || lower.includes("bualuang") || rawText.includes("กรุงเทพ")) {
    return "Bangkok Bank";
  }
  if (lower.includes("krungsri") || rawText.includes("กรุงศรี")) {
    return "Krungsri";
  }
  if (lower.includes("ttb") || rawText.includes("ทหารไทยธนชาต")) {
    return "ttb";
  }
  if (lower.includes("promptpay") || rawText.includes("พร้อมเพย์")) {
    return "PromptPay";
  }
  return null;
}

export function extractSuggestedNote(rawText: string): string | null {
  const lines = normalizeOcrText(rawText)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const memoMatch = line.match(/^(?:บันทึกช่วยจำ|หมายเหตุ|note|memo)\s*[:.-]?\s*(.+)$/i);
    if (memoMatch?.[1]) {
      const cleaned = memoMatch[1].trim();
      if (cleaned.length > 0 && cleaned.length <= 120) {
        return cleaned;
      }
    }
  }
  return null;
}

export async function computeSlipHash(rawText: string): Promise<string | null> {
  const canonical = normalizeOcrText(rawText)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  if (!canonical) {
    return null;
  }

  const encoded = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function inferCategoryFromSlip(rawText: string, note: string | null): string {
  const combined = normalizeOcrText(`${rawText} ${note ?? ""}`).toLowerCase();
  if (
    /(7-?eleven|cp\s*all|grab\s*food|lineman|line\s*man|foodpanda|starbucks|cafe\s*amazon|amazon|kfc|mcdonald|swensen|suki|shabu|coffee|cafe|กาแฟ|ข้าว|อาหาร|ก๋วยเตี๋ยว)/i.test(
      combined
    )
  ) {
    return "อาหาร";
  }
  if (
    /(bts|mrt|bem|bolt|grab\s*car|ptt|bangchak|shell|esso|caltex|susco|easy\s*pass|m-flow|ทางด่วน|น้ำมัน|เดินทาง|แท็กซี่)/i.test(
      combined
    )
  ) {
    return "เดินทาง";
  }
  if (
    /(shopee|lazada|tiktok\s*shop|uniqlo|central|lotus|big\s*c|makro|watson|boots|ikea|ช้อป|เสื้อผ้า)/i.test(
      combined
    )
  ) {
    return "ช้อปปิ้ง";
  }
  if (
    /(ais|true|dtac|3bb|nt\s*broadband|mea|pea|mwa|pwa|การไฟฟ้า|การประปา|ค่าไฟ|ค่าน้ำ|ค่าเน็ต|ค่าโทรศัพท์|ค่าเช่า|ประกัน)/i.test(
      combined
    )
  ) {
    return "บิล";
  }
  return "ทั่วไป";
}

const BANK_ONLY_REGEX =
  /^(?:ธ\.?\s*)?(?:กสิกรไทย|กรุงไทย|ไทยพาณิชย์|กรุงเทพ|กรุงศรี(?:อยุธยา)?|ออมสิน|ทหารไทยธนชาต|ธ\.ก\.ส\.?|ยูโอบี|ซีไอเอ็มบี|ทิสโก้|เกียรตินาคินภัทร|แลนด์แอนด์เฮ้าส์|พร้อมเพย์|ทรูมันนี่|k\+?|k-?plus|kbank|kasikorn(?:bank)?|krungthai(?:\s*next)?|ktb|scb(?:\s*easy)?|bangkok\s*bank|bbl|bualuang|krungsri|kma|ttb(?:\s*touch)?|gsb|mymo|uob|cimb|promptpay|truemoney)(?:\s*(?:bank|public|co\.?,?\s*ltd\.?))?$/i;

const NOISE_LINE_REGEX =
  /(?:โอนเงินสำเร็จ|ชำระเงินสำเร็จ|จ่ายบิลสำเร็จ|เติมเงินสำเร็จ|ทำรายการสำเร็จ|รายการสำเร็จ|transaction\s*successful|transfer\s*successful|payment\s*successful|successful|รหัสอ้างอิง|เลขที่อ้างอิง|เลขที่รายการ|รหัสรายการ|reference|ref\.?\s*(?:no|id)?|จำนวน(?:เงิน)?|ยอด(?:เงิน|โอน|ชำระ|สุทธิ)|ค่าธรรมเนียม|amount|total|fee|บันทึกช่วยจำ|หมายเหตุ|memo|note|วันที่|เวลา|date|time|สแกนตรวจสอบ|ตรวจสอบสลิป|verify\s*slip|e-?slip|promptpay\s*id|รหัสพร้อมเพย์|บัญชีผู้โอน|จากบัญชี|จาก$|from$)/i;

const MASKED_ACCOUNT_REGEX = /(?:x{2,}|X{2,}|\*{2,}|^\d[\d\s-]{6,}$)/;

const PERSON_OR_MERCHANT_PREFIX_REGEX =
  /^(?:นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|บจก\.?|บมจ\.?|หจก\.?|บริษัท|ร้าน|ห้าง|mr\.?|mrs\.?|ms\.?|miss|dr\.?|khun)\s+/i;

const RECIPIENT_LABEL_REGEX =
  /^(?:ไปยัง|ไปที่|ถึง|โอนไปยัง|โอนไปที่|ผู้รับ(?:เงิน|โอน)?|ชื่อผู้รับ|บัญชีผู้รับ|ร้านค้า|ผู้ให้บริการ|to|paid\s*to|transfer\s*to|recipient|beneficiary|merchant|biller)\s*[:.-]?\s*(.*)$/i;

function cleanRecipientCandidate(raw: string): string | null {
  const cleaned = raw
    .replace(/^[\s•·\-–—:>»→↓|_.,'"*~=]+/, "")
    .replace(/[\s•·\-–—|_,'"*~=]+$/, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^(?:UDA|uon|unn|vdn)\.?\s+/i, "บจก. ")
    .replace(/ซี[ฟผ]ี(?=\s*ออลล์)/, "ซีพี")
    .trim();

  if (cleaned.length < 2 || cleaned.length > 80) {
    return null;
  }
  if (BANK_ONLY_REGEX.test(cleaned)) {
    return null;
  }
  if (NOISE_LINE_REGEX.test(cleaned)) {
    return null;
  }
  if (MASKED_ACCOUNT_REGEX.test(cleaned)) {
    return null;
  }
  // Reject lines that are mostly digits/amounts/dates
  if (/^[\d,./:\s+-]+(?:บาท|บ\.|thb|฿|น\.)?$/i.test(cleaned)) {
    return null;
  }
  if (!/[ก-๙a-zA-Z]{2,}/.test(cleaned)) {
    return null;
  }
  // Leftover specks of a logo read as "ay" or "aw"; real short names are capitals (KFC, AIS).
  if (/^[a-zA-Z]{1,3}$/.test(cleaned) && cleaned !== cleaned.toUpperCase()) {
    return null;
  }
  return cleaned;
}

export function extractRecipientName(rawText: string): string | null {
  const normalized = normalizeOcrText(rawText);
  const lines = normalized
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  // Strategy 1: Explicit recipient label ("ไปยัง", "ถึง", "ผู้รับ", "To", "Merchant", etc.)
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(RECIPIENT_LABEL_REGEX);
    if (!match) continue;

    // Name on the same line after the label
    const inlineValue = match[1]?.trim();
    if (inlineValue) {
      const candidate = cleanRecipientCandidate(inlineValue);
      if (candidate) return candidate;
    }

    // Or look ahead up to 3 lines below the label (skipping bank name / account lines)
    for (let offset = 1; offset <= 4 && i + offset < lines.length; offset += 1) {
      const nextLine = lines[i + offset];
      if (/^(?:จำนวน|ยอด|ค่าธรรมเนียม|amount|fee|รหัสอ้างอิง|ref)/i.test(nextLine)) {
        break;
      }
      const candidate = cleanRecipientCandidate(nextLine);
      if (candidate) return candidate;
    }
  }

  // Strategy 2: Two-block layout (e.g. K-PLUS: Sender block first, Recipient block second)
  const namedCandidates: string[] = [];
  for (const line of lines) {
    if (PERSON_OR_MERCHANT_PREFIX_REGEX.test(line)) {
      const candidate = cleanRecipientCandidate(line);
      if (candidate) {
        namedCandidates.push(candidate);
      }
    }
  }
  if (namedCandidates.length >= 2) {
    return namedCandidates[1];
  }

  // Strategy 3: Line immediately above the 2nd bank/masked-account line
  const aboveAccountCandidates: string[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    if (BANK_ONLY_REGEX.test(lines[i]) || MASKED_ACCOUNT_REGEX.test(lines[i])) {
      const prev = cleanRecipientCandidate(lines[i - 1]);
      if (prev && !aboveAccountCandidates.includes(prev)) {
        aboveAccountCandidates.push(prev);
      }
    }
  }
  if (aboveAccountCandidates.length >= 2) {
    return aboveAccountCandidates[1];
  }

  return null;
}

export function buildAutoTransactionNote(
  recipientName: string | null,
  suggestedNote: string | null,
  bankName: string | null
): string | null {
  if (recipientName && suggestedNote) {
    return `โอนให้ ${recipientName} (${suggestedNote})`.slice(0, 300);
  }
  if (recipientName) {
    return `โอนให้ ${recipientName}`.slice(0, 300);
  }
  if (suggestedNote) {
    return suggestedNote.slice(0, 300);
  }
  if (bankName) {
    return `สลิป ${bankName}`;
  }
  return null;
}

export async function parseSlipText(
  rawText: string,
  fallbackNow: Date = new Date()
): Promise<{
  amount: number | null;
  transactionDate: string;
  dateDetected: boolean;
  bankName: string | null;
  recipientName: string | null;
  suggestedNote: string | null;
  slipHash: string | null;
}> {
  const amount = extractAmount(rawText);
  const { transactionDate, dateDetected } = extractTransactionDate(rawText, fallbackNow);
  const bankName = detectBankName(rawText);
  const recipientName = extractRecipientName(rawText);
  const suggestedNote = extractSuggestedNote(rawText);
  const slipHash = await computeSlipHash(rawText);

  return {
    amount,
    transactionDate,
    dateDetected,
    bankName,
    recipientName,
    suggestedNote,
    slipHash,
  };
}
