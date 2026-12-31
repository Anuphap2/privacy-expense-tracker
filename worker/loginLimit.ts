export const IP_LIMIT = { max: 5, windowSeconds: 15 * 60 };
// Caps distributed guessing against a single target (e.g. one username or PIN) without locking out other users.
export const GLOBAL_LIMIT = { max: 60, windowSeconds: 60 * 60 };
export const GUEST_SIGNUP_LIMIT = { max: 10, windowSeconds: 60 * 60 };
export const REGISTER_LIMIT = { max: 5, windowSeconds: 15 * 60 };
export const UPGRADE_LIMIT = { max: 10, windowSeconds: 15 * 60 };
export const ANDROID_EXCHANGE_LIMIT = { max: 20, windowSeconds: 15 * 60 };

const GLOBAL_KEY = "global";

/** IPv6 clients usually own a whole /64, so count that as one address. */
export function clientAddressKey(address: string): string {
  if (!address.includes(":") || address.includes(".")) {
    return address;
  }
  const [head, tail] = address.toLowerCase().split("::");
  const headParts = head ? head.split(":") : [];
  const tailParts = tail ? tail.split(":") : [];
  const zeros = Array<string>(Math.max(0, 8 - headParts.length - tailParts.length)).fill("0");
  const groups = tail === undefined ? headParts : [...headParts, ...zeros, ...tailParts];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}

/** Keyed hash, so raw IP addresses and usernames are never stored in plain text. */
async function hashScopedKey(secret: string, scope: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const data = encoder.encode(`${scope}:${value}`);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function resolveTargetKey(secret: string, targetKey: string): Promise<string> {
  return targetKey === GLOBAL_KEY ? GLOBAL_KEY : hashScopedKey(secret, "login_target", targetKey);
}

async function reserve(
  db: D1Database,
  key: string,
  limit: { max: number; windowSeconds: number },
  now: number
): Promise<number | null> {
  const row = await db
    .prepare(
      `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END
       RETURNING count, window_start`
    )
    .bind(key, now, now - limit.windowSeconds)
    .first<{ count: number; window_start: number }>();

  if (!row) {
    throw new Error("login_attempts returned no row");
  }
  return row.count > limit.max ? Math.max(1, row.window_start + limit.windowSeconds - now) : null;
}

/** Generic per-IP rate limiter for sensitive auth endpoints (register, guest, upgrade, exchange). */
export async function reserveRateLimit(
  db: D1Database,
  secret: string,
  scope: string,
  address: string,
  limit: { max: number; windowSeconds: number },
  now = Math.floor(Date.now() / 1000)
): Promise<number | null> {
  const key = await hashScopedKey(secret, scope, clientAddressKey(address));
  return reserve(db, key, limit, now);
}

/**
 * Counts the attempt before the password is checked, so parallel guesses cannot slip past.
 * Returns seconds to wait when blocked, or null when the attempt may proceed.
 */
export async function reserveLoginAttempt(
  db: D1Database,
  secret: string,
  address: string,
  now = Math.floor(Date.now() / 1000),
  targetKey = GLOBAL_KEY
): Promise<number | null> {
  const ipKey = await hashScopedKey(secret, "login", clientAddressKey(address));
  const blocked = await reserve(db, ipKey, IP_LIMIT, now);
  if (blocked !== null) {
    return blocked;
  }
  await db
    .prepare(`DELETE FROM login_attempts WHERE window_start <= ?`)
    .bind(now - GLOBAL_LIMIT.windowSeconds)
    .run();
  return reserve(db, await resolveTargetKey(secret, targetKey), GLOBAL_LIMIT, now);
}

export async function recordLoginSuccess(
  db: D1Database,
  secret: string,
  address: string,
  targetKey = GLOBAL_KEY
): Promise<void> {
  const ipKey = await hashScopedKey(secret, "login", clientAddressKey(address));
  await db
    .prepare(`DELETE FROM login_attempts WHERE key = ?`)
    .bind(ipKey)
    .run();
  await db
    .prepare(`UPDATE login_attempts SET count = MAX(0, count - 1) WHERE key = ?`)
    .bind(await resolveTargetKey(secret, targetKey))
    .run();
}
