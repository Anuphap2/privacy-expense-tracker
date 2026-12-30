import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onPause?: () => void;
  onResume?: () => void;
}

const ICONS = {
  success: { Icon: CheckCircle2, color: "#6FCF9F" },
  error: { Icon: XCircle, color: "#FF9C8A" },
  warning: { Icon: AlertTriangle, color: "#F7BD85" },
  info: { Icon: Info, color: "#C4CFC9" },
} as const;

export function ToastContainer({ toasts, onDismiss, onPause, onResume }: ToastContainerProps) {
  const latest = toasts[toasts.length - 1];
  const { Icon, color } = ICONS[latest?.variant ?? "info"];
  const assertive = latest?.variant === "error" || latest?.variant === "warning";

  return (
    <div
      role={assertive ? "alert" : "status"}
      aria-live={assertive ? "assertive" : "polite"}
      aria-label="การแจ้งเตือนในแอป"
      className="pointer-events-none fixed inset-x-4 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex justify-center"
    >
      {latest && (
        <button
          key={latest.id}
          type="button"
          onClick={() => onDismiss(latest.id)}
          onMouseEnter={onPause}
          onMouseLeave={onResume}
          onFocus={onPause}
          onBlur={onResume}
          aria-label={[latest.title, latest.description, "แตะเพื่อปิด"].filter(Boolean).join(" ")}
          className="sheet-backdrop pointer-events-auto flex min-h-12 max-w-[min(100%,420px)] items-center gap-3 rounded-2xl border px-4 py-2.5 text-left text-[15px] leading-snug"
          style={{
            backgroundColor: "var(--toast-bg)",
            color: "var(--toast-fg)",
            borderColor: "var(--toast-border)",
            boxShadow: "var(--toast-shadow)",
          }}
        >
          <Icon className="h-5 w-5 shrink-0" style={{ color }} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block font-semibold">{latest.title}</span>
            {latest.description && (
              <span className="line-clamp-2 block text-[13px] opacity-80">{latest.description}</span>
            )}
          </span>
        </button>
      )}
    </div>
  );
}
