import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Moon, Settings, Sparkles, Sun, UserRound } from "lucide-react";
import {
  loginWithAccount,
  loginWithPassword,
  registerAccount,
  startGuestSession,
} from "../lib/api";
import { getNativeApp } from "../lib/nativeApp";
import type { ThemeMode } from "../lib/theme";
import type { AuthProviders, AuthUser } from "../types";
import { DogMascot } from "./DogMascot";

interface LoginScreenProps {
  theme: ThemeMode;
  configured: boolean;
  providers: AuthProviders;
  onToggleTheme: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  google_cancelled: "ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว",
  google_not_configured: "ยังไม่ได้ตั้งค่า Google Login บนเซิร์ฟเวอร์",
  google_state_mismatch: "ลิงก์เข้าสู่ระบบหมดอายุ ลองกดใหม่อีกครั้ง",
  google_token_failed: "เชื่อมกับ Google ไม่สำเร็จ ลองใหม่อีกครั้ง",
  google_profile_failed: "ดึงข้อมูลบัญชี Google ไม่สำเร็จ ลองใหม่อีกครั้ง",
  google_profile_incomplete: "ไม่พบอีเมลจากบัญชี Google นี้",
};

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.1c.95-2.84 3.6-4.94 6.72-4.94z"
      />
    </svg>
  );
}

export function LoginScreen({
  theme,
  configured,
  providers,
  onToggleTheme,
  onAuthenticated,
}: LoginScreenProps) {
  const [panel, setPanel] = useState<"quick" | "account" | "pin">("quick");
  const [accountMode, setAccountMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    if (authError) {
      setError(GOOGLE_ERROR_MESSAGES[authError] ?? "เข้าสู่ระบบด้วย Google ไม่สำเร็จ");
      params.delete("auth_error");
      const next = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
    }
  }, []);

  const nativeApp = getNativeApp();

  function handleGoogleSignIn() {
    setError(null);
    if (nativeApp?.openExternalAuth) {
      nativeApp.openExternalAuth(`${window.location.origin}/api/auth/google?client=android`);
      return;
    }
    window.location.href = "/api/auth/google";
  }

  async function handleGuestStart() {
    setSubmitting(true);
    setError(null);
    try {
      const user = await startGuestSession();
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เริ่มใช้งานไม่สำเร็จ");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAccountSubmit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError("ใส่ชื่อผู้ใช้และรหัสผ่านก่อนนะ");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const user =
        accountMode === "register"
          ? await registerAccount(username.trim(), password)
          : await loginWithAccount(username.trim(), password);
      setPassword("");
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePinSubmit(event: FormEvent) {
    event.preventDefault();
    if (!pin.trim()) {
      setError("ใส่รหัสผ่านก่อนนะ");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const user = await loginWithPassword(pin);
      setPin("");
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="on-hero flex min-h-dvh flex-col bg-[var(--hero)] text-[var(--hero-ink)]">
      <div className="flex justify-end gap-1 px-3 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด"}
          className="icon-btn"
        >
          {theme === "dark" ? (
            <Sun className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Moon className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
        {nativeApp?.webNavReady && (
          <button
            type="button"
            onClick={() => nativeApp.openAutoSync()}
            aria-label="ตั้งค่าแอพ"
            className="icon-btn"
          >
            <Settings className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-end sm:items-center sm:justify-center sm:p-6">
        <div className="w-full sm:max-w-[400px]">
          <div className="flex items-end justify-between gap-4 px-6 sm:px-7">
            <div className="pb-6">
              <h1 className="text-[34px] leading-tight font-bold tracking-tight">DogSearch</h1>
              <p className="mt-1 text-[15px] text-[var(--hero-muted)]">
                จดรายรับรายจ่ายจากสลิป อ่านบนเครื่อง 100%
              </p>
            </div>
            <DogMascot
              mood={error ? "worried" : "happy"}
              size={108}
              peeking
              className="relative z-10 mb-[-4px] shrink-0"
            />
          </div>

          <main className="rounded-t-3xl bg-[var(--bg-surface)] px-6 pt-7 pb-[max(2.5rem,env(safe-area-inset-bottom))] text-[var(--text-ink)] sm:rounded-3xl sm:px-7 sm:pb-7">
            {!configured && (
              <p
                role="alert"
                className="mb-4 rounded-xl bg-[var(--warn-tint)] p-3.5 text-[15px] text-[var(--warn)]"
              >
                เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า <code className="font-semibold">JWT_SECRET</code>
              </p>
            )}

            {error && (
              <p id="login-error" role="alert" className="form-error mb-4">
                {error}
              </p>
            )}

            {panel === "quick" && (
              <div className="space-y-3">
                {providers.google && (
                  <button
                    type="button"
                    disabled={submitting || !configured}
                    onClick={handleGoogleSignIn}
                    className="btn btn-surface w-full"
                  >
                    <GoogleIcon />
                    เข้าสู่ระบบด้วย Google
                  </button>
                )}

                <button
                  type="button"
                  disabled={submitting || !configured}
                  onClick={() => void handleGuestStart()}
                  className="btn btn-action w-full"
                >
                  <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />
                  {submitting ? "กำลังเตรียมสมุดบัญชี" : "เริ่มใช้งานทันที (ไม่ต้องสมัคร)"}
                </button>
                <p className="text-center text-[13px] text-[var(--text-muted)]">
                  แยกสมุดบัญชีส่วนตัวให้เฉพาะเครื่องนี้ทันที ข้อมูลไม่ปนกับคนอื่น
                </p>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setPanel("account");
                    }}
                    className="btn btn-quiet w-full"
                  >
                    <UserRound className="h-[18px] w-[18px]" aria-hidden="true" />
                    เข้าสู่ระบบ / สมัครด้วยชื่อผู้ใช้
                  </button>
                </div>
              </div>
            )}

            {panel === "account" && (
              <form onSubmit={handleAccountSubmit} className="space-y-4">
                <div className="seg" role="group" aria-label="โหมดบัญชี">
                  <button
                    type="button"
                    aria-pressed={accountMode === "login"}
                    onClick={() => {
                      setAccountMode("login");
                      setError(null);
                    }}
                  >
                    เข้าสู่ระบบ
                  </button>
                  <button
                    type="button"
                    aria-pressed={accountMode === "register"}
                    onClick={() => {
                      setAccountMode("register");
                      setError(null);
                    }}
                  >
                    สร้างบัญชีใหม่
                  </button>
                </div>

                <div>
                  <label htmlFor="account-username" className="label">
                    ชื่อผู้ใช้ (ภาษาอังกฤษหรือตัวเลข)
                  </label>
                  <input
                    id="account-username"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    required
                    disabled={submitting || !configured}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="เช่น somchai"
                    className="field"
                  />
                </div>

                <div>
                  <label htmlFor="account-password" className="label">
                    รหัสผ่าน (อย่างน้อย 4 ตัว)
                  </label>
                  <input
                    id="account-password"
                    type="password"
                    autoComplete={accountMode === "register" ? "new-password" : "current-password"}
                    required
                    disabled={submitting || !configured}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="field"
                  />
                </div>

                <button type="submit" disabled={submitting || !configured} className="btn btn-primary w-full">
                  {submitting
                    ? "กำลังดำเนินการ"
                    : accountMode === "register"
                      ? "สร้างบัญชีและเข้าใช้งาน"
                      : "เข้าสู่ระบบ"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setPanel("quick");
                  }}
                  className="btn btn-quiet w-full"
                >
                  กลับไปเลือกวิธีอื่น
                </button>
              </form>
            )}

            {panel === "pin" && (
              <form onSubmit={handlePinSubmit} className="space-y-4">
                <div>
                  <label htmlFor="login-password" className="label">
                    รหัส PIN เดิม (เจ้าของบัญชี)
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    autoFocus
                    required
                    disabled={submitting || !configured}
                    value={pin}
                    onChange={(event) => setPin(event.target.value)}
                    aria-invalid={error !== null}
                    aria-describedby={error ? "login-error" : undefined}
                    className="field"
                  />
                </div>
                <button type="submit" disabled={submitting || !configured} className="btn btn-primary w-full">
                  {submitting ? "กำลังเข้าสู่ระบบ" : "เข้าสู่ระบบด้วย PIN"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setPanel("quick");
                  }}
                  className="btn btn-quiet w-full"
                >
                  กลับไปเลือกวิธีอื่น
                </button>
              </form>
            )}

            {providers.pin && panel !== "pin" && (
              <div className="mt-5 border-t border-[var(--border-hairline)] pt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setPanel("pin");
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  เจ้าของบัญชีเดิม · ใช้รหัส PIN
                </button>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
