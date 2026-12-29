import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { ApiError, loginWithPassword } from "../lib/api";

interface LoginScreenProps {
  onAuthenticated: () => void;
}

export function LoginScreen({ onAuthenticated }: LoginScreenProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F7F7F5] px-4 py-10">
      <div className="w-full max-w-sm border border-[#141413] bg-[#FFFFFF]">
        <div className="border-b border-[#D8D8D2] bg-[#141413] px-5 py-4 text-[#FFFFFF]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-sm font-semibold tracking-tight">SlipLedger</span>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#D8D8D2]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#86EFAC]" aria-hidden="true" />
              Local-First OCR
            </span>
          </div>
          <h1 className="mt-2 text-lg font-semibold leading-snug">ปลดล็อกสมุดบัญชีส่วนตัว</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <p className="text-sm leading-relaxed text-[#57564F]">
            กรอกรหัสผ่านหรือ PIN เพื่อเข้าถึงข้อมูลรายรับรายจ่ายที่ซิงก์ไว้บน Cloudflare D1
          </p>

          <div>
            <label htmlFor="pin-input" className="mb-1.5 block text-sm font-medium text-[#141413]">
              รหัสผ่าน / PIN
            </label>
            <div className="relative flex items-center">
              <Lock
                className="pointer-events-none absolute left-3 h-4 w-4 text-[#57564F]"
                aria-hidden="true"
              />
              <input
                id="pin-input"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="กรอกรหัสผ่าน"
                disabled={submitting}
                className="h-12 w-full rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] pr-12 pl-9 text-base text-[#141413] placeholder:text-[#8A8980] focus:border-[#166534] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                className="absolute right-0.5 flex h-11 w-11 items-center justify-center text-[#57564F] hover:text-[#141413]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="border border-[#B91C1C] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex h-12 w-full items-center justify-center rounded-sm bg-[#166534] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#14532D] active:bg-[#0F3F22] disabled:opacity-60"
          >
            {submitting ? "กำลังตรวจสอบ..." : "เข้าสู่สมุดบัญชี"}
          </button>

          <p className="border-t border-[#EFEFEA] pt-3 text-xs leading-relaxed text-[#57564F]">
            รูปสลิปทุกใบจะถูกอ่านด้วย OCR บนอุปกรณ์ของคุณเท่านั้น ไม่มีการอัปโหลดรูปขึ้นเซิร์ฟเวอร์
          </p>
        </form>
      </div>
    </main>
  );
}
