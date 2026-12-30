import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  avoidBottom?: boolean;
  onDismiss: (id: string) => void;
}

function ToastIcon({ variant }: { variant: ToastVariant }) {
  switch (variant) {
    case "success":
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />;
    case "error":
      return <XCircle className="h-4 w-4 shrink-0 text-[#F87171]" aria-hidden="true" />;
    case "warning":
      return <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />;
    case "info":
      return <Info className="h-4 w-4 shrink-0 text-[#D6D6D0]" aria-hidden="true" />;
  }
}

export function ToastContainer({ toasts, avoidBottom = false, onDismiss }: ToastContainerProps) {
  const latest = toasts[toasts.length - 1];
  if (!latest) {
    return null;
  }

  const positionClass = avoidBottom
    ? "top-3 inset-x-4 justify-center"
    : "bottom-3 inset-x-4 justify-center lg:bottom-4 lg:right-4 lg:left-auto lg:justify-end";

  return (
    <div
      aria-live="polite"
      aria-label="การแจ้งเตือน"
      className={`pointer-events-none fixed z-50 flex ${positionClass}`}
    >
      <button
        type="button"
        role="status"
        onClick={() => onDismiss(latest.id)}
        aria-label={`${latest.title} แตะเพื่อปิด`}
        className="pointer-events-auto inline-flex min-h-[44px] w-fit max-w-[min(92vw,360px)] items-center gap-2.5 rounded-full border border-[#332F2A] bg-[#1C1917]/95 px-4 py-2 text-left text-xs text-[#F5F2EB] shadow-md backdrop-blur-xs transition-opacity hover:bg-[#1C1917]"
      >
        <ToastIcon variant={latest.variant} />
        <span className="min-w-0 flex-1 leading-snug">
          <span className="font-semibold">{latest.title}</span>
          {latest.description && (
            <span className="ml-1.5 text-[#D6D6D0]">{latest.description}</span>
          )}
        </span>
        <X className="h-3.5 w-3.5 shrink-0 text-[#A3A39B]" aria-hidden="true" />
      </button>
    </div>
  );
}
