const STORAGE_KEY = "dogsearch-recipient-category-map-v1";
const MAX_REMEMBERED_RECIPIENTS = 500;

/**
 * Normalizes a slip note / recipient name into a stable lookup key.
 * Strips common Thai transfer prefixes like "โอนให้ " or "รับเงินจาก ".
 */
export function normalizeRecipientKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^(?:โอนให้|รับเงินจาก|จ่ายให้|ชำระให้)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  // Ignore generic bank-only fallbacks so we don't mis-categorize all Krungthai slips together
  if (
    cleaned.length < 2 ||
    /^สลิป\s*(?:krungthai|k\s*plus|scb|bbl|kma|ttb|gsb|truemoney|โอนเงิน)/i.test(cleaned)
  ) {
    return null;
  }

  return cleaned;
}

function readMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, string>;
    }
  } catch {
    // ignore corrupted storage
  }
  return {};
}

function writeMap(map: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map);
    const trimmed =
      entries.length > MAX_REMEMBERED_RECIPIENTS
        ? Object.fromEntries(entries.slice(entries.length - MAX_REMEMBERED_RECIPIENTS))
        : map;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota issues
  }
}

export function lookupRememberedCategory(noteOrRecipient: string | null | undefined): string | null {
  const key = normalizeRecipientKey(noteOrRecipient);
  if (!key) return null;
  const map = readMap();
  return map[key] ?? null;
}

export function rememberRecipientCategory(
  noteOrRecipient: string | null | undefined,
  category: string
): boolean {
  const key = normalizeRecipientKey(noteOrRecipient);
  const cleanCat = category.trim();
  if (!key || !cleanCat) return false;
  const map = readMap();
  map[key] = cleanCat;
  writeMap(map);
  return true;
}

export function clearRememberedCategories(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
