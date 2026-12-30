import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FolderSync,
  ImagePlus,
  Loader2,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sun,
} from "lucide-react";
import {
  ApiError,
  createTransaction,
  deleteTransaction,
  fetchAuthStatus,
  fetchTransactions,
  logoutSession,
  updateTransaction,
} from "./lib/api";
import { lookupRememberedCategory } from "./lib/categoryMemory";
import {
  formatBaht,
  formatMonthLabel,
  getCurrentMonthValue,
  shiftMonthValue,
} from "./lib/format";
import { consumeSharedSlipsFromCache } from "./lib/shareTarget";
import { isSupportedSlipImage, normalizeImageFile } from "./lib/folderWatcher";
import { buildAutoTransactionNote, inferCategoryFromSlip } from "./lib/slipParser";
import { openParallelOcrPool, prewarmSlipOcr } from "./lib/slipReader";
import { applyTheme, loadInitialTheme, type ThemeMode } from "./lib/theme";
import {
  isUncategorizedExpense,
  type CreateTransactionInput,
  type MonthlySummary,
  type Transaction,
  type UpdateTransactionInput,
} from "./types";
import { BalanceHero } from "./components/BalanceHero";
import { CategoryBreakdown } from "./components/CategoryBreakdown";
import { DogMascot } from "./components/DogMascot";
import {
  FolderWatcherPanel,
  type PendingPermissionFolder,
} from "./components/FolderWatcherPanel";
import { LoginScreen } from "./components/LoginScreen";
import { QuickCategorizeModal } from "./components/QuickCategorizeModal";
import { QuickEntryModal } from "./components/QuickEntryModal";
import { ToastContainer, type ToastItem, type ToastVariant } from "./components/ToastContainer";
import { TransactionDetailModal } from "./components/TransactionDetailModal";
import { TransactionList } from "./components/TransactionList";
import { VerificationForm, type QueuedSlipItem } from "./components/VerificationForm";

const AUTO_SAVE_STORAGE_KEY = "slipledger-auto-save-v1";

function loadInitialAutoSave(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY);
    if (raw === "false") return false;
  } catch {
    // default true
  }
  return true;
}

const EMPTY_SUMMARY: MonthlySummary = {
  income: 0,
  expense: 0,
  balance: 0,
  count: 0,
};

export function App() {
  const [authState, setAuthState] = useState<"checking" | "unauthenticated" | "authenticated">(
    "checking"
  );
  const [authConfigured, setAuthConfigured] = useState(true);
  const [month, setMonth] = useState<string>(() => getCurrentMonthValue());
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [summary, setSummary] = useState<MonthlySummary>(EMPTY_SUMMARY);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loadingTx, setLoadingTx] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string | null>(null);

  const [slipQueue, setSlipQueue] = useState<QueuedSlipItem[]>([]);
  const [autoSave, setAutoSave] = useState<boolean>(() => loadInitialAutoSave());
  const [ocrProcessing, setOcrProcessing] = useState(false);
  const [ocrPercent, setOcrPercent] = useState(0);
  const [ocrStage, setOcrStage] = useState("");
  const [batchStatusText, setBatchStatusText] = useState<string | null>(null);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [isDraggingPage, setIsDraggingPage] = useState(false);

  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [quickCategorizeOpen, setQuickCategorizeOpen] = useState(false);
  const [activeFolderCount, setActiveFolderCount] = useState(0);
  const [pendingFolders, setPendingFolders] = useState<PendingPermissionFolder[]>([]);
  const [folderReconnectTrigger, setFolderReconnectTrigger] = useState(0);

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingTx, setDeletingTx] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const slipQueueRef = useRef<QueuedSlipItem[]>([]);
  slipQueueRef.current = slipQueue;
  const ocrCancelRef = useRef(false);
  const slipInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const uncategorizedItems = useMemo(
    () => transactions.filter((tx) => isUncategorizedExpense(tx)),
    [transactions]
  );

  const handleCancelOcr = useCallback(() => {
    ocrCancelRef.current = true;
    setOcrStage("กำลังหยุด...");
  }, []);

  const pushToast = useCallback((variant: ToastVariant, title: string, description?: string) => {
    const id = crypto.randomUUID();
    setToasts([{ id, variant, title, description }]);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const durationMs = variant === "error" || variant === "warning" ? 3800 : 2400;
    toastTimerRef.current = window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  const dismissToast = useCallback((id: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      for (const item of slipQueueRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const loadMonthData = useCallback(async (targetMonth: string) => {
    setLoadingTx(true);
    setTxError(null);
    try {
      const data = await fetchTransactions(targetMonth);
      setSummary(data.summary);
      setTransactions(data.transactions);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState("unauthenticated");
        return;
      }
      setTxError(err instanceof Error ? err.message : "โหลดรายการไม่สำเร็จ");
    } finally {
      setLoadingTx(false);
    }
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((res) => {
        if (!active) return;
        setAuthConfigured(res.configured);
        setAuthState(res.authenticated ? "authenticated" : "unauthenticated");
      })
      .catch(() => {
        if (!active) return;
        setAuthState("unauthenticated");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (authState !== "authenticated") return;
    setActiveCategoryFilter(null);
    void loadMonthData(month);
  }, [authState, month, loadMonthData]);

  useEffect(() => {
    if (authState !== "authenticated") return;
    const timer = window.setTimeout(() => {
      prewarmSlipOcr();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [authState]);

  const handleLogout = useCallback(async () => {
    try {
      await logoutSession();
    } finally {
      setTransactions([]);
      setSummary(EMPTY_SUMMARY);
      setAuthState("unauthenticated");
    }
  }, []);

  const toggleAutoSave = useCallback(() => {
    setAutoSave((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleFilesSelected = useCallback(
    async (files: File[]) => {
      const images = files
        .filter((file) => isSupportedSlipImage(file))
        .map((file) => normalizeImageFile(file));
      if (images.length === 0) {
        pushToast("warning", "ไม่พบไฟล์รูปภาพ");
        return;
      }

      ocrCancelRef.current = false;
      setOcrProcessing(true);
      setOcrPercent(4);
      setOcrStage("กำลังเตรียมตัวอ่านสลิป...");
      setDuplicateWarning(null);

      let queuedCount = 0;
      let savedCount = 0;
      let savedAmountSum = 0;
      let duplicateCount = 0;
      let completedCount = 0;
      let latestSavedMonth: string | null = null;
      let latestSavedMs = -Infinity;
      let lastSavedLabel: string | null = null;
      let wasCancelled = false;

      const pool = await openParallelOcrPool(images.length);
      let nextIndex = 0;

      const processSingleImage = async (index: number, slot: number) => {
        const file = images[index];
        const previewUrl = URL.createObjectURL(file);

        try {
          const parsed = await pool.readSlip(
            file,
            slot,
            images.length === 1
              ? ({ percent, stage }) => {
                  setOcrPercent(percent);
                  setOcrStage(stage);
                }
              : undefined
          );

          if (autoSave && parsed.amount !== null && parsed.amount > 0) {
            if (images.length === 1) {
              setOcrStage("กำลังบันทึก...");
            }
            const autoNote = buildAutoTransactionNote(
              parsed.recipientName,
              parsed.suggestedNote,
              parsed.bankName
            );
            // Recall user's remembered category for this recipient first before keyword inference
            const category =
              lookupRememberedCategory(autoNote) ??
              inferCategoryFromSlip(
                parsed.rawText,
                parsed.recipientName ?? parsed.suggestedNote
              );

            try {
              const created = await createTransaction({
                amount: parsed.amount,
                type: "expense",
                category,
                note: autoNote,
                slip_hash: parsed.slipHash,
                transaction_date: parsed.transactionDate,
              });
              URL.revokeObjectURL(previewUrl);
              savedCount += 1;
              savedAmountSum += created.amount;
              lastSavedLabel = created.note || created.category;

              const createdMs = new Date(created.transaction_date).getTime();
              if (createdMs >= latestSavedMs) {
                latestSavedMs = createdMs;
                const txBangkok = new Date(createdMs + 7 * 60 * 60 * 1000);
                latestSavedMonth = `${txBangkok.getUTCFullYear()}-${String(
                  txBangkok.getUTCMonth() + 1
                ).padStart(2, "0")}`;
              }
              return;
            } catch (saveErr) {
              if (saveErr instanceof ApiError && saveErr.status === 401) {
                URL.revokeObjectURL(previewUrl);
                setAuthState("unauthenticated");
                ocrCancelRef.current = true;
                return;
              }
              if (saveErr instanceof ApiError && saveErr.status === 409) {
                URL.revokeObjectURL(previewUrl);
                duplicateCount += 1;
                return;
              }
            }
          }

          const item: QueuedSlipItem = {
            queueId: crypto.randomUUID(),
            fileName: file.name || `slip-${index + 1}.png`,
            previewUrl,
            parsed,
          };

          setSlipQueue((prev) => [...prev, item]);
          queuedCount += 1;
        } catch {
          URL.revokeObjectURL(previewUrl);
          pushToast("error", `อ่านรูป ${file.name || "นี้"} ไม่ได้`);
        } finally {
          completedCount += 1;
          if (images.length > 1) {
            setBatchStatusText(`อ่านแล้ว ${completedCount}/${images.length} ใบ`);
            setOcrPercent(Math.round((completedCount / images.length) * 100));
            setOcrStage(
              pool.concurrency > 1 ? `อ่านพร้อมกัน ${pool.concurrency} ใบ` : "กำลังอ่านสลิป..."
            );
          }
        }
      };

      try {
        if (images.length > 1) {
          setBatchStatusText(`อ่านแล้ว 0/${images.length} ใบ`);
          setOcrStage(
            pool.concurrency > 1 ? `อ่านพร้อมกัน ${pool.concurrency} ใบ` : "กำลังอ่านสลิป..."
          );
        }

        const runWorkerSlot = async (slot: number) => {
          while (true) {
            if (ocrCancelRef.current) {
              wasCancelled = true;
              break;
            }
            const idx = nextIndex;
            if (idx >= images.length) break;
            nextIndex += 1;
            await processSingleImage(idx, slot);
          }
        };

        await Promise.all(
          Array.from({ length: pool.concurrency }, (_, slot) => runWorkerSlot(slot))
        );

        if (savedCount > 0) {
          if (latestSavedMonth && latestSavedMonth !== month) {
            setMonth(latestSavedMonth);
          } else {
            await loadMonthData(month);
          }
        }

        if (wasCancelled) {
          pushToast(
            "info",
            savedCount > 0
              ? `หยุดอ่านแล้ว (บันทึกไปแล้ว ${savedCount} ใบ)`
              : "หยุดการอ่านสลิปแล้ว"
          );
        } else if (savedCount === 1 && duplicateCount === 0 && queuedCount === 0) {
          pushToast(
            "success",
            `บันทึกแล้ว ${formatBaht(savedAmountSum)}`,
            lastSavedLabel ?? undefined
          );
        } else if (savedCount > 0) {
          const notes: string[] = [];
          if (duplicateCount > 0) notes.push(`ข้ามซ้ำ ${duplicateCount} ใบ`);
          if (queuedCount > 0) notes.push(`รอตรวจเอง ${queuedCount} ใบ`);
          pushToast(
            "success",
            `บันทึกแล้ว ${savedCount} ใบ (${formatBaht(savedAmountSum)})`,
            notes.length > 0 ? notes.join(", ") : undefined
          );
        } else if (duplicateCount > 0 && queuedCount === 0) {
          pushToast("warning", `สลิปซ้ำ ${duplicateCount} ใบ (ข้ามแล้ว)`);
        } else if (queuedCount > 0) {
          pushToast(
            "info",
            autoSave ? `อ่านยอดไม่ได้ ${queuedCount} ใบ` : `พร้อมบันทึก ${queuedCount} ใบ`,
            "ตรวจสอบแล้วกดบันทึกด้านล่าง"
          );
        }
      } finally {
        await pool.releaseBurstWorkers();
        setOcrProcessing(false);
        setOcrPercent(0);
        setOcrStage("");
        setBatchStatusText(null);
      }
    },
    [autoSave, loadMonthData, month, pushToast]
  );

  // Consume shared images from PWA Web Share Target (?shared=true) ONLY once authenticated
  useEffect(() => {
    if (authState !== "authenticated") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("shared") !== "true") return;

    params.delete("shared");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
    window.history.replaceState({}, "", nextUrl);

    void consumeSharedSlipsFromCache().then((files) => {
      if (files.length > 0) {
        void handleFilesSelected(files);
      }
    });
  }, [authState, handleFilesSelected]);

  // Global Ctrl+V clipboard paste listener
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (
        authState !== "authenticated" ||
        selectedTx ||
        quickEntryOpen ||
        foldersOpen ||
        quickCategorizeOpen ||
        ocrProcessing
      ) {
        return;
      }
      const items = event.clipboardData?.items;
      if (!items) return;

      const pastedImages: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            pastedImages.push(
              new File([file], file.name || `pasted-slip-${Date.now()}.png`, {
                type: file.type,
              })
            );
          }
        }
      }

      if (pastedImages.length > 0) {
        event.preventDefault();
        void handleFilesSelected(pastedImages);
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [
    authState,
    selectedTx,
    quickEntryOpen,
    foldersOpen,
    quickCategorizeOpen,
    ocrProcessing,
    handleFilesSelected,
  ]);

  const activeSlip = slipQueue[0] ?? null;

  const removeHeadSlip = useCallback(() => {
    setSlipQueue((prev) => {
      if (prev.length === 0) return prev;
      URL.revokeObjectURL(prev[0].previewUrl);
      return prev.slice(1);
    });
    setDuplicateWarning(null);
  }, []);

  const clearAllSlips = useCallback(() => {
    setSlipQueue((prev) => {
      for (const item of prev) {
        URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    setDuplicateWarning(null);
  }, []);

  async function handleCreateTransaction(input: CreateTransactionInput): Promise<boolean> {
    setSubmittingForm(true);
    setDuplicateWarning(null);

    try {
      const created = await createTransaction(input);
      if (activeSlip && input.slip_hash === activeSlip.parsed.slipHash) {
        removeHeadSlip();
      }
      pushToast(
        "success",
        `บันทึกแล้ว ${formatBaht(created.amount)}`,
        created.note || created.category
      );

      const txBangkok = new Date(new Date(created.transaction_date).getTime() + 7 * 60 * 60 * 1000);
      const txMonth = `${txBangkok.getUTCFullYear()}-${String(txBangkok.getUTCMonth() + 1).padStart(
        2,
        "0"
      )}`;
      if (txMonth !== month) {
        setMonth(txMonth);
      } else {
        await loadMonthData(month);
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState("unauthenticated");
        return false;
      }
      if (err instanceof ApiError && err.status === 409) {
        setDuplicateWarning("สลิปนี้เคยบันทึกไปแล้ว");
        pushToast("warning", "สลิปนี้เคยบันทึกไปแล้ว");
        return false;
      }
      pushToast("error", "บันทึกไม่สำเร็จ", err instanceof Error ? err.message : undefined);
      return false;
    } finally {
      setSubmittingForm(false);
    }
  }

  async function handleSaveEdit(id: string, input: UpdateTransactionInput) {
    setSavingEdit(true);
    try {
      await updateTransaction(id, input);
      setSelectedTx(null);
      pushToast("success", "บันทึกการแก้ไขแล้ว");
      await loadMonthData(month);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState("unauthenticated");
        return;
      }
      pushToast("error", "แก้ไขไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteTransaction(id: string) {
    setDeletingTx(true);
    try {
      await deleteTransaction(id);
      setSelectedTx(null);
      pushToast("success", "ลบรายการแล้ว");
      await loadMonthData(month);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState("unauthenticated");
        return;
      }
      pushToast("error", "ลบไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setDeletingTx(false);
    }
  }

  async function handleQuickAssignCategory(txIds: string[], category: string) {
    try {
      await Promise.all(txIds.map((id) => updateTransaction(id, { category })));
      pushToast(
        "success",
        txIds.length > 1
          ? `จัดเป็น "${category}" แล้ว ${txIds.length} รายการ`
          : `จัดเป็น "${category}" แล้ว`
      );
      await loadMonthData(month);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState("unauthenticated");
        return;
      }
      pushToast("error", "จัดหมวดไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    }
  }

  function handlePageDragEnter(event: DragEvent<HTMLDivElement>) {
    if (ocrProcessing) return;
    if (Array.from(event.dataTransfer.types).includes("Files")) {
      event.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingPage(true);
    }
  }

  function handlePageDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingPage(false);
    }
  }

  function handlePageDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingPage(false);
    if (ocrProcessing) return;
    const files = Array.from(event.dataTransfer.files)
      .filter((f) => isSupportedSlipImage(f))
      .map((f) => normalizeImageFile(f));
    if (files.length > 0) {
      void handleFilesSelected(files);
    }
  }

  if (authState === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-muted)]">
        <div className="flex flex-col items-center gap-3">
          <DogMascot mood="sniffing" size={56} />
          <p className="text-sm font-medium">กำลังตรวจสอบสิทธิ์...</p>
        </div>
      </div>
    );
  }

  if (authState === "unauthenticated") {
    return (
      <LoginScreen
        theme={theme}
        configured={authConfigured}
        onToggleTheme={toggleTheme}
        onAuthenticated={() => setAuthState("authenticated")}
      />
    );
  }

  const ocrProgressBanner = ocrProcessing ? (
    <div
      className="cozy-card rounded-2xl px-4 py-3.5"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-[var(--text-ink)]">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
          <span className="truncate">
            {batchStatusText ? `${batchStatusText} (${ocrStage})` : ocrStage}
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <span className="tabular-nums text-xs font-bold text-[var(--accent-text)]">
            {ocrPercent}%
          </span>
          {batchStatusText && (
            <button
              type="button"
              onClick={handleCancelOcr}
              className="inline-flex h-11 items-center rounded-xl border border-[var(--expense-over)]/40 bg-[var(--expense-tint)] px-3 text-xs font-bold text-[var(--expense-ink)]"
            >
              หยุด
            </button>
          )}
        </div>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ocrPercent}
        aria-label="ความคืบหน้าการอ่านสลิป"
        className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bar-track)]"
      >
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150"
          style={{ width: `${Math.max(8, Math.min(100, ocrPercent))}%` }}
        />
      </div>
    </div>
  ) : null;

  const reconnectFolderBanner =
    pendingFolders.length > 0 ? (
      <button
        type="button"
        onClick={() => setFolderReconnectTrigger((n) => n + 1)}
        className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-[var(--accent-text)]/40 bg-[var(--accent-tint)] px-3.5 py-2.5 text-left text-[var(--accent-ink)] transition-opacity hover:opacity-90"
      >
        <span className="flex items-center gap-2 text-xs font-bold">
          <FolderSync className="h-4 w-4 shrink-0" aria-hidden="true" />
          โฟลเดอร์ {pendingFolders.map((f) => f.label).join(", ")} รอแตะเพื่อเฝ้าดูต่อ
        </span>
        <span className="shrink-0 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-bold text-[#FFFFFF]">
          เปิดเฝ้าดูต่อ
        </span>
      </button>
    ) : null;

  const uncategorizedBanner =
    uncategorizedItems.length > 0 ? (
      <button
        type="button"
        onClick={() => setQuickCategorizeOpen(true)}
        className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-tint)] px-3.5 py-2.5 text-left text-[var(--warn)] transition-opacity hover:opacity-90"
      >
        <span className="flex items-center gap-2 text-xs font-bold">
          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--warn)]" aria-hidden="true" />
          รอจัดหมวด {uncategorizedItems.length} รายการ (แตะจัดหมวดไว)
        </span>
        <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
    ) : null;

  return (
    <div
      onDragEnter={handlePageDragEnter}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes("Files")) {
          e.preventDefault();
        }
      }}
      onDragLeave={handlePageDragLeave}
      onDrop={handlePageDrop}
      className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] transition-colors"
    >
      {/* Hidden shared file picker triggered by both Mobile bottom bar & Desktop sidebar */}
      <input
        ref={slipInputRef}
        type="file"
        accept="image/*"
        multiple
        disabled={ocrProcessing}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
            .filter((file) => isSupportedSlipImage(file))
            .map((file) => normalizeImageFile(file));
          if (files.length > 0) {
            void handleFilesSelected(files);
          }
          event.target.value = "";
        }}
        className="sr-only"
        id="slip-file-input"
      />

      {/* Full-page Drag & Drop overlay (replaces bulky dashed box) */}
      {isDraggingPage && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop)] p-6">
          <div className="cozy-card flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-[var(--accent-text)] px-8 py-8 text-center">
            <DogMascot mood="sniffing" size={76} />
            <p className="text-base font-bold text-[var(--text-ink)]">
              ปล่อยรูปสลิปตรงนี้ได้เลย!
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              น้องหมาจะอ่านบนเครื่องแล้วบันทึกให้อัตโนมัติ
            </p>
          </div>
        </div>
      )}

      {/* Responsive Header: Compact Month + Settings on Mobile; Full Brand + Month + Controls on Desktop */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
          {/* Left: Brand on Desktop, Month Switcher on Mobile */}
          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-2.5 lg:flex">
              <DogMascot mood={ocrProcessing ? "sniffing" : "happy"} size={36} />
              <h1 className="font-brand text-lg font-extrabold tracking-tight text-[var(--text-ink)]">
                DogSearch
              </h1>
            </div>

            <div className="flex items-center gap-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 lg:ml-3">
              <button
                type="button"
                onClick={() => setMonth((prev) => shiftMonthValue(prev, -1))}
                aria-label="เดือนก่อนหน้า"
                className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)] lg:h-9 lg:w-9"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="px-1.5 text-sm font-bold text-[var(--text-ink)]">
                {formatMonthLabel(month)}
              </span>
              <button
                type="button"
                onClick={() => setMonth((prev) => shiftMonthValue(prev, 1))}
                aria-label="เดือนถัดไป"
                className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)] lg:h-9 lg:w-9"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Right: Single Settings button on Mobile; Hint + Theme + Folder + Logout on Desktop */}
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden text-xs text-[var(--text-muted)] xl:inline">
              ลากสลิปวางได้ทั้งหน้า หรือกด Ctrl+V
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "สลับเป็นธีมสว่าง" : "สลับเป็นธีมมืด"}
              title={theme === "dark" ? "ธีมสว่าง" : "ธีมมืด"}
              className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] lg:flex"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setFoldersOpen(true)}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-xs font-semibold text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Settings className="h-4 w-4 shrink-0 text-[var(--text-muted)] lg:hidden" aria-hidden="true" />
              <FolderSync className="hidden h-4 w-4 shrink-0 text-[var(--text-muted)] lg:block" aria-hidden="true" />
              <span className="lg:hidden">ตั้งค่า</span>
              <span className="hidden lg:inline">โฟลเดอร์</span>
              {activeFolderCount > 0 && (
                <span
                  aria-label={`กำลังเฝ้าดู ${activeFolderCount} โฟลเดอร์`}
                  className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-text)]"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="ออกจากระบบ"
              title="ออกจากระบบ"
              className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] transition-colors hover:bg-[var(--expense-tint)] hover:text-[var(--expense-ink)] lg:flex"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content: Mobile stacks balance -> uncategorized -> search -> today; Desktop is 2-column (Left List, Right Sticky Summary) */}
      <main className="mx-auto max-w-5xl px-4 pt-4 pb-28 sm:px-6 lg:py-6 lg:pb-16">
        <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr] lg:items-start lg:gap-6">
          {/* Mobile-only compact Balance Hero at very top (zero card border clutter so first transaction appears above the fold!) */}
          <div className="lg:hidden">
            <BalanceHero summary={summary} ocrProcessing={ocrProcessing} compact />
          </div>

          {/* Left Column (Desktop) / Main Flow (Mobile): Folder Reconnect + Uncategorized + OCR Progress + Verification + Day-Grouped List */}
          <div className="space-y-3.5">
            {reconnectFolderBanner}
            {uncategorizedBanner}
            {ocrProgressBanner}

            {activeSlip && (
              <VerificationForm
                activeSlip={activeSlip}
                queueCount={slipQueue.length}
                submitting={submittingForm}
                duplicateWarning={duplicateWarning}
                onSubmit={handleCreateTransaction}
                onSkipSlip={removeHeadSlip}
                onClearAllSlips={clearAllSlips}
              />
            )}

            <TransactionList
              month={month}
              transactions={transactions}
              loading={loadingTx}
              error={txError}
              activeCategoryFilter={activeCategoryFilter}
              onChangeCategoryFilter={setActiveCategoryFilter}
              onRetry={() => void loadMonthData(month)}
              onSelectTransaction={(tx) => setSelectedTx(tx)}
            />
          </div>

          {/* Right Column (Desktop Sticky): Balance Hero + Primary Actions + Category Breakdown */}
          <aside className="hidden space-y-4 lg:sticky lg:top-20 lg:block">
            <BalanceHero summary={summary} ocrProcessing={ocrProcessing} />

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={ocrProcessing}
                onClick={() => slipInputRef.current?.click()}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[#FFFFFF] shadow-[0_2px_0_#135232] transition-all hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                เพิ่มสลิป
              </button>
              <button
                type="button"
                onClick={() => setQuickEntryOpen(true)}
                className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-sm font-bold text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                จดเอง
              </button>
            </div>

            <CategoryBreakdown
              transactions={transactions}
              activeCategory={activeCategoryFilter}
              onSelectCategory={setActiveCategoryFilter}
            />
          </aside>
        </div>
      </main>

      {/* Mobile Sticky Bottom Bar (min 48px primary & secondary buttons) */}
      <div className="fixed right-0 bottom-0 left-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-4 py-3 backdrop-blur-xs lg:hidden">
        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          <button
            type="button"
            disabled={ocrProcessing}
            onClick={() => slipInputRef.current?.click()}
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[#FFFFFF] shadow-[0_2px_0_#135232] transition-all hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            เพิ่มสลิป
          </button>
          <button
            type="button"
            onClick={() => setQuickEntryOpen(true)}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-5 text-sm font-bold text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            จดเอง
          </button>
        </div>
      </div>

      {/* Modals & Sheets */}
      <QuickEntryModal
        open={quickEntryOpen}
        submitting={submittingForm}
        onClose={() => setQuickEntryOpen(false)}
        onSubmit={handleCreateTransaction}
      />

      <QuickCategorizeModal
        open={quickCategorizeOpen}
        uncategorizedItems={uncategorizedItems}
        onClose={() => setQuickCategorizeOpen(false)}
        onAssignCategory={handleQuickAssignCategory}
      />

      <FolderWatcherPanel
        open={foldersOpen}
        onClose={() => setFoldersOpen(false)}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={() => void handleLogout()}
        ocrProcessing={ocrProcessing}
        autoSave={autoSave}
        onToggleAutoSave={toggleAutoSave}
        onActiveCountChange={setActiveFolderCount}
        onPendingPermissionChange={setPendingFolders}
        reconnectTrigger={folderReconnectTrigger}
        onNewSlipsDetected={handleFilesSelected}
        onNotify={pushToast}
      />

      <TransactionDetailModal
        transaction={selectedTx}
        saving={savingEdit}
        deleting={deletingTx}
        onClose={() => setSelectedTx(null)}
        onSave={handleSaveEdit}
        onDelete={handleDeleteTransaction}
      />

      <ToastContainer
        toasts={toasts}
        avoidBottom={true}
        onDismiss={dismissToast}
      />
    </div>
  );
}

export default App;
