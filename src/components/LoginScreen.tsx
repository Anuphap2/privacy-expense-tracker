import { useState, type FormEvent } from "react";
import { Lock, Moon, Sun } from "lucide-react";
import { loginWithPassword } from "../lib/api";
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
      setError("กรุณากรอกรหัสผ่านหรือ PIN");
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

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-10 text-[var(--text-ink)]">
      <div className="fixed top-4 right-4">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "สลับเป็นธีมสว่าง" : "สลับเป็นธีมมืด"}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <main className="cozy-card w-full max-w-sm rounded-2xl p-6">
        <div className="flex flex-col items-center text-center">
          <DogMascot mood="happy" size={72} />
          <h1 className="font-brand mt-3 text-xl font-extrabold text-[var(--text-ink)]">
            DogSearch
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            ใส่รหัสผ่านส่วนตัวเพื่อเปิดดูและบันทึกรายการของคุณ
          </p>
        </div>

        {!configured && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-[var(--warn-border)]/50 bg-[var(--warn-tint)] p-3 text-xs leading-relaxed text-[var(--warn)]"
          >
            ระบบล็อก API ไว้แล้ว แต่ยังไม่ได้ตั้งค่า{" "}
            <code className="font-mono font-semibold">APP_PASSWORD</code> บนเซิร์ฟเวอร์ (รัน{" "}
            <code className="font-mono">npx wrangler secret put APP_PASSWORD</code>)
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-muted)]"
            >
              รหัสผ่าน / PIN
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                autoFocus
                required
                disabled={submitting || !configured}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="กรอกรหัสผ่านของคุณ"
                className="h-12 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pr-3.5 pl-10 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent-text)] focus:bg-[var(--bg-surface)] focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-[var(--expense-tint)] px-3.5 py-2.5 text-xs font-medium text-[var(--expense-ink)]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !configured}
            className="h-12 w-full rounded-xl bg-[var(--accent)] text-sm font-bold text-[#FFFFFF] shadow-[0_2px_0_#135232] transition-all hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {submitting ? "กำลังตรวจสอบ..." : "เข้าสู่ระบบ"}
          </button>
        </form>
      </main>
    </div>
  );
}
