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
  onDismiss: (id: string) => void;
}

const VARIANT_STYLES: Record<ToastVariant, string> = {
  success: "border-[#166534]/30 bg-[#EDF7F0] text-[#14532D]",
  error: "border-[#B91C1C]/30 bg-[#FDF2F2] text-[#991B1B]",
  warning: "border-[#D97706]/40 bg-[#FFFBEB] text-[#92400E]",
  info: "border-[#E4E4DE] bg-[#FFFFFF] text-[#181816]",
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  switch (variant) {
    case "success":
      return <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "error":
      return <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "warning":
      return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "info":
      return <Info className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-label="การแจ้งเตือน"
      className="fixed right-4 bottom-4 left-4 z-50 flex flex-col gap-2 sm:left-auto sm:w-96"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${VARIANT_STYLES[toast.variant]}`}
        >
          <div className="mt-0.5">
            <ToastIcon variant={toast.variant} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold leading-snug">{toast.title}</p>
            {toast.description && (
              <p className="mt-0.5 text-xs leading-relaxed opacity-85">{toast.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="ปิดการแจ้งเตือน"
            className="-mt-1.5 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
