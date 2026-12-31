import { AlertTriangle, CheckCircle2, Info, RotateCcw, XCircle } from "lucide-react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  action?: ToastAction;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onPause?: () => void;
  onResume?: () => void;
}

const ICONS = {
  success: { Icon: CheckCircle2, color: "#5EDBA5" },
  error: { Icon: XCircle, color: "#FF9B89" },
  warning: { Icon: AlertTriangle, color: "#F9C48A" },
  info: { Icon: Info, color: "#B8C7BF" },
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
        <div
          key={latest.id}
          onMouseEnter={onPause}
          onMouseLeave={onResume}
          onFocus={onPause}
          onBlur={onResume}
          className="sheet-backdrop pointer-events-auto flex min-h-12 max-w-[min(100%,420px)] items-center gap-3 rounded-full border py-2 pr-3 pl-4 text-left text-[14.5px] leading-snug"
          style={{
            backgroundColor: "var(--toast-bg)",
            color: "var(--toast-fg)",
            borderColor: "var(--toast-border)",
            boxShadow: "var(--toast-shadow)",
          }}
        >
          <button
            type="button"
            onClick={() => onDismiss(latest.id)}
            aria-label={[latest.title, latest.description, "แตะเพื่อปิด"].filter(Boolean).join(" ")}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <Icon className="h-[19px] w-[19px] shrink-0" style={{ color }} aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-semibold">{latest.title}</span>
              {latest.description && (
                <span className="line-clamp-1 block text-[12.5px] opacity-75">{latest.description}</span>
              )}
            </span>
          </button>
          {latest.action && (
            <button
              type="button"
              onClick={() => {
                const fn = latest.action?.onClick;
                onDismiss(latest.id);
                fn?.();
              }}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-white/15 px-3 text-[13px] font-semibold text-white transition-colors hover:bg-white/25 active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {latest.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
