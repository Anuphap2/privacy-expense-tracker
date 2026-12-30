import { Hono } from "hono";
import {
  type AppBindings,
  clearSessionCookie,
  hasValidSession,
  issueSessionCookie,
  requireAuth,
  timingSafeStringEqual,
} from "./auth";
import { recordLoginSuccess, reserveLoginAttempt } from "./loginLimit";
import { settingsRoute } from "./settings";
import { transactionsRoute } from "./transactions";

const app = new Hono<AppBindings>();

// Strict Privacy & Cache Guard for all API routes
app.use("/api/*", async (c, next) => {
  const contentType = (c.req.header("content-type") || "").toLowerCase();
  if (contentType.startsWith("image/") || contentType.includes("multipart/form-data")) {
    return c.json(
      {
        error: "เซิร์ฟเวอร์ไม่อนุญาตให้อัปโหลดรูปภาพ การอ่านสลิปต้องทำบนเครื่องผู้ใช้เท่านั้น",
        code: "PRIVACY_UPLOAD_BLOCKED",
      },
      415
    );
  }
  await next();
  c.header("Cache-Control", "no-store");
});

app.get("/api/health", (c) => {
  return c.json({ ok: true });
});

app.get("/api/auth/me", async (c) => {
  const authenticated = await hasValidSession(c);
  const configured = Boolean(c.env.APP_PASSWORD && c.env.JWT_SECRET);
  return c.json({ authenticated, configured });
});

app.post("/api/auth/login", async (c) => {
  if (!c.env.APP_PASSWORD || !c.env.JWT_SECRET) {
    console.error(JSON.stringify({ event: "auth_misconfigured" }));
    return c.json(
      {
        error: "ยังไม่ได้ตั้งค่า APP_PASSWORD บนเซิร์ฟเวอร์ กรุณาตั้งค่าผ่าน wrangler secret put APP_PASSWORD",
        code: "AUTH_NOT_CONFIGURED",
      },
      503
    );
  }

  let body: { password?: unknown };
  try {
    body = await c.req.json<{ password?: unknown }>();
  } catch {
    return c.json({ error: "กรุณาระบุรหัสผ่านในรูปแบบ JSON" }, 400);
  }

  if (typeof body.password !== "string" || body.password.length === 0) {
    return c.json({ error: "กรุณากรอกรหัสผ่านหรือ PIN" }, 400);
  }

  const clientAddress = c.req.header("cf-connecting-ip") ?? "unknown";
  const retryAfter = await reserveLoginAttempt(c.env.DB, c.env.JWT_SECRET, clientAddress);
  if (retryAfter !== null) {
    console.warn(JSON.stringify({ event: "auth_login_rate_limited" }));
    c.header("Retry-After", String(retryAfter));
    return c.json(
      {
        error: `ลองรหัสผ่านหลายครั้งเกินไป รออีก ${Math.ceil(retryAfter / 60)} นาทีแล้วลองใหม่`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429
    );
  }

  const matched = await timingSafeStringEqual(body.password, c.env.APP_PASSWORD);
  if (!matched) {
    console.log(JSON.stringify({ event: "auth_login_failed" }));
    return c.json({ error: "รหัสผ่านไม่ถูกต้อง", code: "INVALID_CREDENTIALS" }, 401);
  }

  await recordLoginSuccess(c.env.DB, c.env.JWT_SECRET, clientAddress);
  await issueSessionCookie(c);
  console.log(JSON.stringify({ event: "auth_login_success" }));
  return c.json({ authenticated: true });
});

app.post("/api/auth/logout", (c) => {
  clearSessionCookie(c);
  console.log(JSON.stringify({ event: "auth_logout" }));
  return c.json({ authenticated: false });
});

// Protect ALL transaction and settings routes with HttpOnly JWT cookie
app.use("/api/transactions", requireAuth);
app.use("/api/transactions/*", requireAuth);
app.route("/api/transactions", transactionsRoute);

app.use("/api/settings", requireAuth);
app.use("/api/settings/*", requireAuth);
app.route("/api/settings", settingsRoute);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "ไม่พบ API endpoint ที่ร้องขอ" }, 404);
  }
  return c.text("Not Found", 404);
});

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: "unhandled_worker_error",
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return c.json({ error: "เกิดข้อผิดพลาดภายในระบบ" }, 500);
});

export default app;
