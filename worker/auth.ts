import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sign, verify } from "hono/jwt";

export const SESSION_COOKIE_NAME = "expense_session";
export const OAUTH_STATE_COOKIE_NAME = "dogsearch_oauth_state";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const OAUTH_STATE_TTL_SECONDS = 60 * 10; // 10 minutes
const PBKDF2_ITERATIONS = 100_000;

export type AuthProvider = "google" | "local" | "guest" | "owner";

export interface SessionUser {
  id: string;
  provider: AuthProvider;
  name: string;
  email: string | null;
  username: string | null;
  avatarUrl: string | null;
}

export interface UserRow {
  id: string;
  auth_provider: string;
  google_sub: string | null;
  email: string | null;
  username: string | null;
  password_hash: string | null;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  last_login_at: string;
}

export interface AuthEnv extends Env {
  APP_PASSWORD?: string;
  JWT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  OWNER_EMAIL?: string;
  APP_ORIGIN?: string;
}

export interface AppVariables {
  userId: string;
  user: SessionUser;
}

export interface AppBindings {
  Bindings: AuthEnv;
  Variables: AppVariables;
}

export function isGoogleAuthConfigured(env: AuthEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim() && env.JWT_SECRET);
}

export function isPinAuthConfigured(env: AuthEnv): boolean {
  return Boolean(env.APP_PASSWORD && env.JWT_SECRET);
}

export function isSecureRequest(c: Context<AppBindings>): boolean {
  const forwardedProto = c.req.header("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim().toLowerCase() === "https";
  }
  try {
    return new URL(c.req.url).protocol === "https:";
  } catch {
    return true;
  }
}

export function getPublicOrigin(c: Context<AppBindings>): string {
  const configuredOrigin = c.env.APP_ORIGIN?.trim();
  if (configuredOrigin) {
    try {
      const parsed = new URL(configuredOrigin);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall through to the Worker request URL origin
    }
  }
  return new URL(c.req.url).origin;
}

/**
 * Defense-in-depth CSRF check for mutating API routes.
 * Allows same-origin browser requests and non-browser native clients (e.g. Android OkHttp
 * which omits Origin / Sec-Fetch-Site), while blocking cross-site browser requests.
 */
export function isCrossSiteMutationRequest(c: Context<AppBindings>): boolean {
  const method = c.req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return false;
  }
  const fetchSite = c.req.header("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") {
    return true;
  }
  const originHeader = c.req.header("origin")?.trim();
  if (!originHeader) {
    return false;
  }
  try {
    const requestOrigin = new URL(originHeader).origin;
    const allowedOrigin = getPublicOrigin(c);
    const currentOrigin = new URL(c.req.url).origin;
    return requestOrigin !== allowedOrigin && requestOrigin !== currentOrigin;
  } catch {
    return true;
  }
}

function constantTimeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  if (typeof (crypto.subtle as { timingSafeEqual?: (x: BufferSource, y: BufferSource) => boolean }).timingSafeEqual === "function") {
    return (crypto.subtle as { timingSafeEqual: (x: BufferSource, y: BufferSource) => boolean }).timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function timingSafeStringEqual(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return constantTimeBytesEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomUrlToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return bytesToBase64Url(new Uint8Array(digest));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") {
    return false;
  }
  const iterations = Number.parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 300_000) {
    return false;
  }
  const salt = base64UrlToBytes(parts[2]);
  const expected = base64UrlToBytes(parts[3]);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    expected.length * 8
  );
  const actual = new Uint8Array(derived);
  return constantTimeBytesEqual(actual, expected);
}

export function normalizeUsername(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function userRowToSessionUser(row: UserRow): SessionUser {
  const provider: AuthProvider =
    row.auth_provider === "google" ||
    row.auth_provider === "local" ||
    row.auth_provider === "guest" ||
    row.auth_provider === "owner"
      ? row.auth_provider
      : "local";
  return {
    id: row.id,
    provider,
    name: row.display_name || row.username || row.email || "ผู้ใช้ DogSearch",
    email: row.email ?? null,
    username: row.username ?? null,
    avatarUrl: row.avatar_url ?? null,
  };
}

export const OWNER_SESSION_USER: SessionUser = {
  id: "owner",
  provider: "owner",
  name: "เจ้าของบัญชี",
  email: null,
  username: null,
  avatarUrl: null,
};

export async function signSessionToken(secret: string, user: SessionUser): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: user.id,
      provider: user.provider,
      name: user.name,
      email: user.email,
      username: user.username,
      avatarUrl: user.avatarUrl,
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    },
    secret,
    "HS256"
  );
}

export async function issueSessionCookie(
  c: Context<AppBindings>,
  user: SessionUser = OWNER_SESSION_USER
): Promise<string> {
  const secret = c.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }
  const token = await signSessionToken(secret, user);

  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return token;
}

export function clearSessionCookie(c: Context<AppBindings>): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: "Lax",
  });
}

export async function setOAuthStateCookie(
  c: Context<AppBindings>,
  data: { state: string; verifier: string; client: "web" | "android" }
): Promise<void> {
  const secret = c.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  const now = Math.floor(Date.now() / 1000);
  const signed = await sign(
    {
      ...data,
      iat: now,
      exp: now + OAUTH_STATE_TTL_SECONDS,
    },
    secret,
    "HS256"
  );
  setCookie(c, OAUTH_STATE_COOKIE_NAME, signed, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: "Lax",
    path: "/",
    maxAge: OAUTH_STATE_TTL_SECONDS,
  });
}

export async function consumeOAuthStateCookie(
  c: Context<AppBindings>
): Promise<{ state: string; verifier: string; client: "web" | "android" } | null> {
  const raw = getCookie(c, OAUTH_STATE_COOKIE_NAME);
  deleteCookie(c, OAUTH_STATE_COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: "Lax",
  });
  const secret = c.env.JWT_SECRET;
  if (!raw || !secret) return null;
  try {
    const payload = await verify(raw, secret, "HS256");
    if (
      typeof payload.state === "string" &&
      typeof payload.verifier === "string" &&
      (payload.client === "web" || payload.client === "android")
    ) {
      return {
        state: payload.state,
        verifier: payload.verifier,
        client: payload.client,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getSessionUser(c: Context<AppBindings>): Promise<SessionUser | null> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  const secret = c.env.JWT_SECRET;
  if (!token || !secret) {
    return null;
  }
  try {
    const payload = await verify(token, secret, "HS256");
    if (typeof payload.sub !== "string" || !payload.sub.trim()) {
      return null;
    }
    const sub = payload.sub.trim();
    const rawProvider = payload.provider;
    const provider: AuthProvider =
      rawProvider === "google" ||
      rawProvider === "local" ||
      rawProvider === "guest" ||
      rawProvider === "owner"
        ? rawProvider
        : sub === "owner"
          ? "owner"
          : "local";

    return {
      id: sub,
      provider,
      name:
        typeof payload.name === "string" && payload.name.trim()
          ? payload.name.trim()
          : sub === "owner"
            ? "เจ้าของบัญชี"
            : "ผู้ใช้ DogSearch",
      email: typeof payload.email === "string" ? payload.email : null,
      username: typeof payload.username === "string" ? payload.username : null,
      avatarUrl: typeof payload.avatarUrl === "string" ? payload.avatarUrl : null,
    };
  } catch {
    return null;
  }
}

export async function hasValidSession(c: Context<AppBindings>): Promise<boolean> {
  return (await getSessionUser(c)) !== null;
}

export const requireAuth: MiddlewareHandler<AppBindings> = async (c, next) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: "กรุณาเข้าสู่ระบบก่อนใช้งาน", code: "UNAUTHORIZED" }, 401);
  }
  c.set("userId", user.id);
  c.set("user", user);
  await next();
};
