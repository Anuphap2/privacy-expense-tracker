import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE =
  "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary";

// One history entry is shared by all sheets, so the phone's Back button closes the open sheet
// instead of leaving the app.
const openSheets: Array<() => void> = [];
let hasHistoryEntry = false;
let ignoreNextPop = false;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (ignoreNextPop) {
      ignoreNextPop = false;
      return;
    }
    hasHistoryEntry = false;
    openSheets[openSheets.length - 1]?.();
  });
}

function enterHistory(close: () => void): void {
  openSheets.push(close);
  if (!hasHistoryEntry) {
    window.history.pushState({ dogsearchSheet: true }, "");
    hasHistoryEntry = true;
  }
}

function leaveHistory(close: () => void): void {
  const idx = openSheets.indexOf(close);
  if (idx >= 0) openSheets.splice(idx, 1);
  // Wait a tick: another sheet opening right now keeps using the same entry.
  window.setTimeout(() => {
    if (openSheets.length === 0 && hasHistoryEntry) {
      hasHistoryEntry = false;
      ignoreNextPop = true;
      window.history.back();
    }
  }, 0);
}

export function Modal({ open, title, onClose, children }: ModalProps) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement;
    if (previouslyFocused && !dialogRef.current?.contains(previouslyFocused)) {
      returnFocusRef.current = previouslyFocused;
    }

    if (!dialogRef.current?.contains(document.activeElement)) {
      dialogRef.current?.focus();
    }

    const appRoot = document.getElementById("root") as (HTMLElement & { inert?: boolean }) | null;
    const prevInert = appRoot?.inert ?? false;
    if (appRoot) appRoot.inert = true;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
      ).filter((el) => el.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const outside = !dialogRef.current.contains(active);
      if (event.shiftKey && (outside || active === first || active === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (outside || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    const closeFromBack = () => onCloseRef.current();
    enterHistory(closeFromBack);

    return () => {
      document.body.style.overflow = previousOverflow;
      if (appRoot) appRoot.inert = prevInert;
      window.removeEventListener("keydown", handleKeyDown);
      leaveHistory(closeFromBack);
      if (returnFocusRef.current instanceof HTMLElement) {
        returnFocusRef.current.focus({ preventScroll: true });
      }
      returnFocusRef.current = null;
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return createPortal(
    <div
      className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[var(--backdrop)] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="sheet max-h-[92%] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl bg-[var(--bg-surface)] text-[var(--text-ink)] outline-none sm:rounded-3xl"
      >
        <div className="sticky top-0 z-10 bg-[var(--bg-surface)]">
          <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-[var(--border-hairline)]" />
          </div>
          <div className="flex items-center justify-between py-2 pr-2.5 pl-5">
            <h2 id={headingId} className="text-[17px] font-semibold">
              {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="ปิดหน้าต่าง" className="icon-btn">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="px-5 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>,
    document.body
  );
}
