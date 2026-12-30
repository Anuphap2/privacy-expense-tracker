import { useState, type FormEvent } from "react";
import { Moon, Settings, Sun } from "lucide-react";
import { loginWithPassword } from "../lib/api";
import { getNativeApp } from "../lib/nativeApp";
import type { ThemeMode } from "../lib/theme";
import { DogMascot } from "./DogMascot";

interface LoginScreenProps {
  theme: ThemeMode;
  configured: boolean;
  onToggleTheme: () => void;
  onAuthenticated: () => void;
}

export function LoginScreen({
  theme,
  configured,
  onToggleTheme,
  onAuthenticated,
}: LoginScreenProps) {
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!password.trim()) {
      setError("ใส่รหัสผ่านก่อนนะ");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await loginWithPassword(password);
      setPassword("");
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setSubmitting(false);
    }
  }

  const nativeApp = getNativeApp();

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
        <div className="w-full sm:max-w-sm">
          <div className="flex items-end justify-between gap-4 px-6 sm:px-7">
            <div className="pb-7">
              <h1 className="text-[34px] leading-tight font-bold">DogSearch</h1>
              <p className="mt-1 text-[15px] text-[var(--hero-muted)]">บัญชีส่วนตัวที่จดให้จากสลิป</p>
            </div>
            <DogMascot
              mood={error ? "worried" : "happy"}
              size={104}
              peeking
              className="relative z-10 mb-[-3px] shrink-0"
            />
          </div>

          <main className="rounded-t-3xl bg-[var(--bg-surface)] px-6 pt-7 pb-[max(2.5rem,env(safe-area-inset-bottom))] text-[var(--text-ink)] sm:rounded-3xl sm:px-7 sm:pb-7">
            {!configured && (
              <p
                role="alert"
                className="mb-4 rounded-xl bg-[var(--warn-tint)] p-3.5 text-[15px] text-[var(--warn)]"
              >
                เซิร์ฟเวอร์ยังไม่ได้ตั้งรหัสผ่าน รัน{" "}
                <code className="font-semibold break-all">npx wrangler secret put APP_PASSWORD</code>{" "}
                แล้วเปิดหน้านี้ใหม่
              </p>
            )}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-password" className="label">
                  รหัสผ่านหรือ PIN
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  required
                  disabled={submitting || !configured}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={error !== null}
                  aria-describedby={error ? "login-error" : undefined}
                  className="field"
                />
              </div>
              {error && (
                <p id="login-error" role="alert" className="form-error">
                  {error}
                </p>
              )}
              <button type="submit" disabled={submitting || !configured} className="btn btn-primary w-full">
                {submitting ? "กำลังเข้าสู่ระบบ" : "เข้าสู่ระบบ"}
              </button>
            </form>
          </main>
        </div>
      </div>
    </div>
  );
}
