import { Hono } from "hono";
import {
  type AppBindings,
  clearSessionCookie,
  consumeOAuthStateCookie,
  getPublicOrigin,
  getSessionUser,
  hashPassword,
  isCrossSiteMutationRequest,
  isGoogleAuthConfigured,
  isPinAuthConfigured,
  isSecureRequest,
  issueSessionCookie,
  normalizeUsername,
  OWNER_SESSION_USER,
  randomUrlToken,
  requireAuth,
  SESSION_COOKIE_NAME,
  setOAuthStateCookie,
  sha256Base64Url,
  timingSafeStringEqual,
  type SessionUser,
  type UserRow,
  userRowToSessionUser,
  verifyPassword,
} from "./auth";
import {
  ANDROID_EXCHANGE_LIMIT,
  GUEST_SIGNUP_LIMIT,
  REGISTER_LIMIT,
  UPGRADE_LIMIT,
  recordLoginSuccess,
  reserveLoginAttempt,
  reserveRateLimit,
} from "./loginLimit";
import { settingsRoute } from "./settings";
import { transactionsRoute } from "./transactions";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const ANDROID_AUTH_CALLBACK_URI = "dogsearch://auth-callback";
const ANDROID_CODE_TTL_SECONDS = 60 * 5;
const MIN_PASSWORD_LENGTH = 8;

const app = new Hono<AppBindings>();

// Strict Privacy, CSRF, Security Headers & Cache Guard for all API routes
app.use("/api/*", async (c, next) => {
  if (isCrossSiteMutationRequest(c)) {
    return c.json(
      {
        error: "ไม่อนุญาตให้ส่งคำขอข้ามโดเมน",
        code: "CSRF_BLOCKED",
      },
      403
    );
  }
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
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (isSecureRequest(c)) {
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
});

app.get("/api/health", (c) => {
  return c.json({ ok: true });
});

app.get("/api/auth/me", async (c) => {
  const user = await getSessionUser(c);
  const jwtReady = Boolean(c.env.JWT_SECRET);
  return c.json({
    authenticated: user !== null,
    configured: jwtReady,
    providers: {
      google: isGoogleAuthConfigured(c.env),
      account: jwtReady,
      guest: jwtReady,
      pin: isPinAuthConfigured(c.env),
    },
    user,
  });
});

// 1-Tap Instant Start: creates an isolated private workspace with zero signup friction
app.post("/api/auth/guest", async (c) => {
  if (!c.env.JWT_SECRET) {
    return c.json({ error: "ระบบยังไม่ได้ตั้งค่า JWT_SECRET", code: "AUTH_NOT_CONFIGURED" }, 503);
  }
  const clientAddress = c.req.header("cf-connecting-ip") ?? "unknown";
  const retryAfter = await reserveRateLimit(
    c.env.DB,
    c.env.JWT_SECRET,
    "guest",
    clientAddress,
    GUEST_SIGNUP_LIMIT
  );
  if (retryAfter !== null) {
    c.header("Retry-After", String(retryAfter));
    return c.json(
      {
        error: `สร้างบัญชีบ่อยเกินไป รออีก ${Math.ceil(retryAfter / 60)} นาทีแล้วลองใหม่`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429
    );
  }

  const id = `u_${crypto.randomUUID()}`;
  const displayName = "บัญชีเครื่องนี้";
  await c.env.DB.prepare(
    `INSERT INTO users (id, auth_provider, display_name) VALUES (?, 'guest', ?)`
  )
    .bind(id, displayName)
    .run();

  const user: SessionUser = {
    id,
    provider: "guest",
    name: displayName,
    email: null,
    username: null,
    avatarUrl: null,
  };
  await issueSessionCookie(c, user);
  console.log(JSON.stringify({ event: "auth_guest_created" }));
  return c.json({ authenticated: true, user }, 201);
});

// Simple Username + Password registration
app.post("/api/auth/register", async (c) => {
  if (!c.env.JWT_SECRET) {
    return c.json({ error: "ระบบยังไม่ได้ตั้งค่า JWT_SECRET", code: "AUTH_NOT_CONFIGURED" }, 503);
  }

  const clientAddress = c.req.header("cf-connecting-ip") ?? "unknown";
  const retryAfter = await reserveRateLimit(
    c.env.DB,
    c.env.JWT_SECRET,
    "register",
    clientAddress,
    REGISTER_LIMIT
  );
  if (retryAfter !== null) {
    c.header("Retry-After", String(retryAfter));
    return c.json(
      {
        error: `สมัครสมาชิกบ่อยเกินไป รออีก ${Math.ceil(retryAfter / 60)} นาทีแล้วลองใหม่`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429
    );
  }

  let body: { username?: unknown; password?: unknown; name?: unknown };
  try {
    body = await c.req.json<{ username?: unknown; password?: unknown; name?: unknown }>();
  } catch {
    return c.json({ error: "ข้อมูล JSON ไม่ถูกต้อง" }, 400);
  }

  const username = normalizeUsername(body.username);
  if (!username) {
    return c.json(
      { error: "ชื่อผู้ใช้ต้องมี 3–32 ตัว ใช้ได้เฉพาะ a-z, 0-9, จุด, ขีด และ _" },
      400
    );
  }
  if (
    typeof body.password !== "string" ||
    body.password.length < MIN_PASSWORD_LENGTH ||
    body.password.length > 128
  ) {
    return c.json({ error: `รหัสผ่านต้องมีอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร` }, 400);
  }
  const displayName =
    typeof body.name === "string" && body.name.trim()
      ? body.name.trim().slice(0, 60)
      : username;

  const existing = await c.env.DB.prepare(`SELECT id FROM users WHERE username = ? LIMIT 1`)
    .bind(username)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: "ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่นนะ", code: "USERNAME_TAKEN" }, 409);
  }

  const id = `u_${crypto.randomUUID()}`;
  const passwordHash = await hashPassword(body.password);
  try {
    await c.env.DB.prepare(
      `INSERT INTO users (id, auth_provider, username, password_hash, display_name)
       VALUES (?, 'local', ?, ?, ?)`
    )
      .bind(id, username, passwordHash, displayName)
      .run();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE") && message.includes("username")) {
      return c.json({ error: "ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่นนะ", code: "USERNAME_TAKEN" }, 409);
    }
    throw err;
  }

  const user: SessionUser = {
    id,
    provider: "local",
    name: displayName,
    email: null,
    username,
    avatarUrl: null,
  };
  await issueSessionCookie(c, user);
  console.log(JSON.stringify({ event: "auth_register_success" }));
  return c.json({ authenticated: true, user }, 201);
});

// Simple Username + Password login
app.post("/api/auth/login-account", async (c) => {
  if (!c.env.JWT_SECRET) {
    return c.json({ error: "ระบบยังไม่ได้ตั้งค่า JWT_SECRET", code: "AUTH_NOT_CONFIGURED" }, 503);
  }

  let body: { username?: unknown; password?: unknown };
  try {
    body = await c.req.json<{ username?: unknown; password?: unknown }>();
  } catch {
    return c.json({ error: "ข้อมูล JSON ไม่ถูกต้อง" }, 400);
  }

  const username = normalizeUsername(body.username);
  if (!username || typeof body.password !== "string" || body.password.length === 0) {
    return c.json({ error: "ใส่ชื่อผู้ใช้และรหัสผ่านให้ครบนะ" }, 400);
  }

  const clientAddress = c.req.header("cf-connecting-ip") ?? "unknown";
  const targetKey = `account:${username}`;
  const retryAfter = await reserveLoginAttempt(
    c.env.DB,
    c.env.JWT_SECRET,
    clientAddress,
    undefined,
    targetKey
  );
  if (retryAfter !== null) {
    c.header("Retry-After", String(retryAfter));
    return c.json(
      {
        error: `ลองหลายครั้งเกินไป รออีก ${Math.ceil(retryAfter / 60)} นาทีแล้วลองใหม่`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429
    );
  }

  const row = await c.env.DB.prepare(
    `SELECT id, auth_provider, google_sub, email, username, password_hash, display_name, avatar_url, created_at, last_login_at
     FROM users WHERE username = ? LIMIT 1`
  )
    .bind(username)
    .first<UserRow>();

  if (!row || !row.password_hash || !(await verifyPassword(body.password, row.password_hash))) {
    console.log(JSON.stringify({ event: "auth_account_login_failed" }));
    return c.json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง", code: "INVALID_CREDENTIALS" }, 401);
  }

  await recordLoginSuccess(c.env.DB, c.env.JWT_SECRET, clientAddress, targetKey);
  await c.env.DB.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`)
    .bind(row.id)
    .run();

  const user = userRowToSessionUser(row);
  await issueSessionCookie(c, user);
  console.log(JSON.stringify({ event: "auth_account_login_success" }));
  return c.json({ authenticated: true, user });
});

// Upgrade a 1-tap guest account to Username + Password so they can sync across devices
app.post("/api/auth/upgrade", requireAuth, async (c) => {
  const currentUser = c.get("user");
  if (currentUser.provider !== "guest") {
    return c.json({ error: "บัญชีนี้ตั้งค่าการเข้าสู่ระบบไว้แล้ว" }, 400);
  }

  const clientAddress = c.req.header("cf-connecting-ip") ?? "unknown";
  const retryAfter = await reserveRateLimit(
    c.env.DB,
    c.env.JWT_SECRET!,
    "upgrade",
    clientAddress,
    UPGRADE_LIMIT
  );
  if (retryAfter !== null) {
    c.header("Retry-After", String(retryAfter));
    return c.json(
      {
        error: `ลองหลายครั้งเกินไป รออีก ${Math.ceil(retryAfter / 60)} นาทีแล้วลองใหม่`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429
    );
  }

  let body: { username?: unknown; password?: unknown; name?: unknown };
  try {
    body = await c.req.json<{ username?: unknown; password?: unknown; name?: unknown }>();
  } catch {
    return c.json({ error: "ข้อมูล JSON ไม่ถูกต้อง" }, 400);
  }

  const username = normalizeUsername(body.username);
  if (!username) {
    return c.json(
      { error: "ชื่อผู้ใช้ต้องมี 3–32 ตัว ใช้ได้เฉพาะ a-z, 0-9, จุด, ขีด และ _" },
      400
    );
  }
  if (
    typeof body.password !== "string" ||
    body.password.length < MIN_PASSWORD_LENGTH ||
    body.password.length > 128
  ) {
    return c.json({ error: `รหัสผ่านต้องมีอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร` }, 400);
  }

  const existing = await c.env.DB.prepare(`SELECT id FROM users WHERE username = ? LIMIT 1`)
    .bind(username)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: "ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่นนะ", code: "USERNAME_TAKEN" }, 409);
  }

  const displayName =
    typeof body.name === "string" && body.name.trim()
      ? body.name.trim().slice(0, 60)
      : username;
  const passwordHash = await hashPassword(body.password);

  try {
    await c.env.DB.prepare(
      `UPDATE users
       SET auth_provider = 'local', username = ?, password_hash = ?, display_name = ?, last_login_at = datetime('now')
       WHERE id = ?`
    )
      .bind(username, passwordHash, displayName, currentUser.id)
      .run();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE") && message.includes("username")) {
      return c.json({ error: "ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่นนะ", code: "USERNAME_TAKEN" }, 409);
    }
    throw err;
  }

  const updatedUser: SessionUser = {
    id: currentUser.id,
    provider: "local",
    name: displayName,
    email: null,
    username,
    avatarUrl: null,
  };
  await issueSessionCookie(c, updatedUser);
  console.log(JSON.stringify({ event: "auth_guest_upgraded" }));
  return c.json({ authenticated: true, user: updatedUser });
});

// Google OAuth 2.0 Authorization Code + PKCE start
app.get("/api/auth/google", async (c) => {
  if (!isGoogleAuthConfigured(c.env)) {
    return c.redirect("/?auth_error=google_not_configured");
  }
  const client = c.req.query("client") === "android" ? "android" : "web";
  const state = randomUrlToken(24);
  const verifier = randomUrlToken(32);
  const challenge = await sha256Base64Url(verifier);
  const redirectUri = `${getPublicOrigin(c)}/api/auth/google/callback`;

  await setOAuthStateCookie(c, { state, verifier, client });

  const params = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return c.redirect(`${GOOGLE_AUTH_URL}?${params.toString()}`);
});

// Google OAuth 2.0 callback
app.get("/api/auth/google/callback", async (c) => {
  const oauthError = c.req.query("error");
  const saved = await consumeOAuthStateCookie(c);
  const failRedirect = (reason: string) => {
    if (saved?.client === "android") {
      return c.redirect(`${ANDROID_AUTH_CALLBACK_URI}?error=${encodeURIComponent(reason)}`);
    }
    return c.redirect(`/?auth_error=${encodeURIComponent(reason)}`);
  };

  if (oauthError) {
    return failRedirect("google_cancelled");
  }
  if (!isGoogleAuthConfigured(c.env)) {
    return failRedirect("google_not_configured");
  }

  const code = c.req.query("code");
  const returnedState = c.req.query("state");
  if (!saved || !code || !returnedState || !(await timingSafeStringEqual(returnedState, saved.state))) {
    return failRedirect("google_state_mismatch");
  }

  const redirectUri = `${getPublicOrigin(c)}/api/auth/google/callback`;
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: c.env.GOOGLE_CLIENT_SECRET!.trim(),
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: saved.verifier,
    }),
  });

  if (!tokenRes.ok) {
    console.error(JSON.stringify({ event: "google_token_exchange_failed", status: tokenRes.status }));
    return failRedirect("google_token_failed");
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return failRedirect("google_token_failed");
  }

  const profileRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!profileRes.ok) {
    console.error(JSON.stringify({ event: "google_userinfo_failed", status: profileRes.status }));
    return failRedirect("google_profile_failed");
  }

  const profile = (await profileRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };
  if (!profile.sub || !profile.email) {
    return failRedirect("google_profile_incomplete");
  }
  if (profile.email_verified !== true) {
    return failRedirect("google_email_unverified");
  }

  const normalizedEmail = profile.email.trim().toLowerCase();
  const displayName = (profile.name?.trim() || normalizedEmail.split("@")[0]).slice(0, 80);
  const avatarUrl = profile.picture?.trim() || null;
  const ownerEmail = c.env.OWNER_EMAIL?.trim().toLowerCase();
  const isOwnerGoogle = Boolean(ownerEmail && normalizedEmail === ownerEmail);

  let row = await c.env.DB.prepare(
    `SELECT id, auth_provider, google_sub, email, username, password_hash, display_name, avatar_url, created_at, last_login_at
     FROM users WHERE google_sub = ? OR email = ? LIMIT 1`
  )
    .bind(profile.sub, normalizedEmail)
    .first<UserRow>();

  let userId: string;
  if (row) {
    userId = row.id;
    await c.env.DB.prepare(
      `UPDATE users
       SET google_sub = ?, email = ?, display_name = ?, avatar_url = ?, auth_provider = 'google', last_login_at = datetime('now')
       WHERE id = ?`
    )
      .bind(profile.sub, normalizedEmail, displayName, avatarUrl, userId)
      .run();
  } else {
    // Owner's Google account directly owns id='owner' so all existing legacy transactions & settings belong to them!
    userId = isOwnerGoogle ? "owner" : `u_${crypto.randomUUID()}`;
    await c.env.DB.prepare(
      `INSERT INTO users (id, auth_provider, google_sub, email, display_name, avatar_url)
       VALUES (?, 'google', ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         auth_provider = 'google',
         google_sub = excluded.google_sub,
         email = excluded.email,
         display_name = excluded.display_name,
         avatar_url = excluded.avatar_url,
         last_login_at = datetime('now')`
    )
      .bind(userId, profile.sub, normalizedEmail, displayName, avatarUrl)
      .run();
  }

  // If OWNER_EMAIL was set after the owner previously signed in with a non-'owner' id, migrate legacy rows once
  if (isOwnerGoogle && userId !== "owner") {
    await c.env.DB.prepare(`UPDATE transactions SET user_id = ? WHERE user_id = 'owner'`)
      .bind(userId)
      .run();
    await c.env.DB.prepare(
      `INSERT OR IGNORE INTO app_settings (user_id, key, value, updated_at)
       SELECT ?, key, value, updated_at FROM app_settings WHERE user_id = 'owner'`
    )
      .bind(userId)
      .run();
    await c.env.DB.prepare(`DELETE FROM app_settings WHERE user_id = 'owner'`).run();
  }

  const user: SessionUser = {
    id: userId,
    provider: "google",
    name: displayName,
    email: normalizedEmail,
    username: row?.username ?? null,
    avatarUrl,
  };

  if (saved.client === "android") {
    const handoffCode = randomUrlToken(32);
    const expiresAt = Math.floor(Date.now() / 1000) + ANDROID_CODE_TTL_SECONDS;
    await c.env.DB.prepare(
      `DELETE FROM android_auth_codes WHERE expires_at < ?`
    )
      .bind(Math.floor(Date.now() / 1000))
      .run();
    await c.env.DB.prepare(
      `INSERT INTO android_auth_codes (code, user_id, expires_at) VALUES (?, ?, ?)`
    )
      .bind(handoffCode, userId, expiresAt)
      .run();
    console.log(JSON.stringify({ event: "auth_google_android_handoff" }));
    return c.redirect(`${ANDROID_AUTH_CALLBACK_URI}?code=${encodeURIComponent(handoffCode)}`);
  }

  await issueSessionCookie(c, user);
  console.log(JSON.stringify({ event: "auth_google_login_success" }));
  return c.redirect("/");
});

// Android exchanges single-use OAuth handoff code for an active HttpOnly session cookie
app.post("/api/auth/android-exchange", async (c) => {
  if (!c.env.JWT_SECRET) {
    return c.json({ error: "ระบบยังไม่ได้ตั้งค่า JWT_SECRET" }, 503);
  }
  const clientAddress = c.req.header("cf-connecting-ip") ?? "unknown";
  const retryAfter = await reserveRateLimit(
    c.env.DB,
    c.env.JWT_SECRET,
    "android_exchange",
    clientAddress,
    ANDROID_EXCHANGE_LIMIT
  );
  if (retryAfter !== null) {
    c.header("Retry-After", String(retryAfter));
    return c.json(
      {
        error: `ลองหลายครั้งเกินไป รออีก ${Math.ceil(retryAfter / 60)} นาทีแล้วลองใหม่`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429
    );
  }

  let body: { code?: unknown };
  try {
    body = await c.req.json<{ code?: unknown }>();
  } catch {
    return c.json({ error: "ข้อมูล JSON ไม่ถูกต้อง" }, 400);
  }
  if (typeof body.code !== "string" || body.code.length < 16) {
    return c.json({ error: "โค้ดยืนยันไม่ถูกต้อง" }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const codeRow = await c.env.DB.prepare(
    `DELETE FROM android_auth_codes WHERE code = ? RETURNING code, user_id, expires_at`
  )
    .bind(body.code)
    .first<{ code: string; user_id: string; expires_at: number }>();

  if (!codeRow || codeRow.expires_at < now) {
    return c.json({ error: "ลิงก์เข้าสู่ระบบหมดอายุแล้ว ลองใหม่อีกครั้ง" }, 401);
  }

  const userRow = await c.env.DB.prepare(
    `SELECT id, auth_provider, google_sub, email, username, password_hash, display_name, avatar_url, created_at, last_login_at
     FROM users WHERE id = ? LIMIT 1`
  )
    .bind(codeRow.user_id)
    .first<UserRow>();

  if (!userRow) {
    console.warn(JSON.stringify({ event: "auth_android_exchange_user_missing" }));
    return c.json({ error: "ไม่พบบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง", code: "ACCOUNT_NOT_FOUND" }, 401);
  }

  const user: SessionUser = userRowToSessionUser(userRow);
  const token = await issueSessionCookie(c, user);
  return c.json({
    authenticated: true,
    user,
    sessionCookie: `${SESSION_COOKIE_NAME}=${token}`,
  });
});

// Legacy single-user Owner PIN login (optional fallback)
app.post("/api/auth/login", async (c) => {
  if (!c.env.APP_PASSWORD || !c.env.JWT_SECRET) {
    console.error(JSON.stringify({ event: "auth_misconfigured" }));
    return c.json(
      {
        error: "ยังไม่ได้ตั้งค่า APP_PASSWORD บนเซิร์ฟเวอร์",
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
  const retryAfter = await reserveLoginAttempt(
    c.env.DB,
    c.env.JWT_SECRET,
    clientAddress,
    undefined,
    "pin"
  );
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

  await recordLoginSuccess(c.env.DB, c.env.JWT_SECRET, clientAddress, "pin");
  await issueSessionCookie(c, OWNER_SESSION_USER);
  console.log(JSON.stringify({ event: "auth_login_success" }));
  return c.json({ authenticated: true, user: OWNER_SESSION_USER });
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
