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
}

const ICONS = {
  success: { Icon: CheckCircle2, color: "#6FCF9F" },
  error: { Icon: XCircle, color: "#FF9C8A" },
  warning: { Icon: AlertTriangle, color: "#F7BD85" },
  info: { Icon: Info, color: "#C4CFC9" },
} as const;

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  const latest = toasts[toasts.length - 1];
  const { Icon, color } = ICONS[latest?.variant ?? "info"];

  return (
    <div
      aria-live="polite"
      aria-label="การแจ้งเตือนในแอพ"
      className="pointer-events-none fixed inset-x-4 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex justify-center"
    >
      {latest && (
        <button
          key={latest.id}
          type="button"
          onClick={() => onDismiss(latest.id)}
          aria-label={`${latest.title} ${latest.description ?? ""} แตะเพื่อปิด`}
          className="sheet-backdrop pointer-events-auto flex min-h-12 max-w-[min(100%,420px)] items-center gap-3 rounded-2xl bg-[#17211C] px-4 py-2.5 text-left text-[15px] leading-snug text-[#F2F6F4]"
          style={{ boxShadow: "var(--lift-shadow)" }}
        >
          <Icon className="h-5 w-5 shrink-0" style={{ color }} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block font-semibold">{latest.title}</span>
            {latest.description && (
              <span className="block truncate text-[13px] text-[#C4CFC9]">{latest.description}</span>
            )}
          </span>
        </button>
      )}
    </div>
  );
}
