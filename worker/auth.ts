import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sign, verify } from "hono/jwt";

export const SESSION_COOKIE_NAME = "expense_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export interface AuthEnv extends Env {
  APP_PASSWORD?: string;
  JWT_SECRET?: string;
}

export interface AppBindings {
  Bindings: AuthEnv;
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

export async function timingSafeStringEqual(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

export async function issueSessionCookie(c: Context<AppBindings>): Promise<void> {
  const secret = c.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }
  const now = Math.floor(Date.now() / 1000);
  const token = await sign(
    {
      sub: "owner",
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    },
    secret,
    "HS256"
  );

  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(c: Context<AppBindings>): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: "Lax",
  });
}

export async function hasValidSession(c: Context<AppBindings>): Promise<boolean> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  const secret = c.env.JWT_SECRET;
  if (!token || !secret) {
    return false;
  }
  try {
    const payload = await verify(token, secret, "HS256");
    return payload.sub === "owner";
  } catch {
    return false;
  }
}

export const requireAuth: MiddlewareHandler<AppBindings> = async (c, next) => {
  const valid = await hasValidSession(c);
  if (!valid) {
    return c.json({ error: "กรุณาเข้าสู่ระบบก่อนใช้งาน", code: "UNAUTHORIZED" }, 401);
  }
  await next();
};
