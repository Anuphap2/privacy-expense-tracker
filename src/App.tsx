import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FolderSync, LogOut, Moon, Sun } from "lucide-react";
import {
  ApiError,
  createTransaction,
  deleteTransaction,
  fetchAuthStatus,
  fetchTransactions,
  logoutSession,
  updateTransaction,
} from "./lib/api";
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
import type {
  CreateTransactionInput,
  MonthlySummary,
  Transaction,
  UpdateTransactionInput,
} from "./types";
import { ConfirmDeleteModal } from "./components/ConfirmDeleteModal";
import { DogMascot } from "./components/DogMascot";
import { EditTransactionModal } from "./components/EditTransactionModal";
import { FolderWatcherPanel } from "./components/FolderWatcherPanel";
import { LoginScreen } from "./components/LoginScreen";
import { QuickEntryModal } from "./components/QuickEntryModal";
import { SlipDropzone } from "./components/SlipDropzone";
import { ToastContainer, type ToastItem, type ToastVariant } from "./components/ToastContainer";
import { TransactionTable } from "./components/TransactionTable";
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

  const [slipQueue, setSlipQueue] = useState<QueuedSlipItem[]>([]);
  const [autoSave, setAutoSave] = useState<boolean>(() => loadInitialAutoSave());
  const [ocrProcessing, setOcrProcessing] = useState(false);
  const [ocrPercent, setOcrPercent] = useState(0);
  const [ocrStage, setOcrStage] = useState("");
  const [batchStatusText, setBatchStatusText] = useState<string | null>(null);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [activeFolderCount, setActiveFolderCount] = useState(0);

  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const slipQueueRef = useRef<QueuedSlipItem[]>([]);
  slipQueueRef.current = slipQueue;
  const ocrCancelRef = useRef(false);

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
            const category = inferCategoryFromSlip(
              parsed.rawText,
              parsed.recipientName ?? parsed.suggestedNote
            );
            const autoNote = buildAutoTransactionNote(
              parsed.recipientName,
              parsed.suggestedNote,
              parsed.bankName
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

        await Promise.all(Array.from({ length: pool.concurrency }, (_, slot) => runWorkerSlot(slot)));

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

  // Global Ctrl+V clipboard paste listener for slip images
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (editingTx || deletingTx || quickEntryOpen || foldersOpen || ocrProcessing) return;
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
  }, [editingTx, deletingTx, quickEntryOpen, foldersOpen, ocrProcessing, handleFilesSelected]);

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
      setEditingTx(null);
      pushToast("success", "บันทึกการแก้ไขแล้ว");
      await loadMonthData(month);
    } catch (err) {
      pushToast("error", "แก้ไขไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete(id: string) {
    setConfirmingDelete(true);
    try {
      await deleteTransaction(id);
      setDeletingTx(null);
      pushToast("success", "ลบรายการแล้ว");
      await loadMonthData(month);
    } catch (err) {
      pushToast("error", "ลบไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setConfirmingDelete(false);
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

  const mascotMood = ocrProcessing
    ? "sniffing"
    : summary.count === 0
      ? "happy"
      : summary.balance >= 0 && summary.income > 0
        ? "proud"
        : "happy";

  const companionSpeech = ocrProcessing
    ? "กำลังดมกลิ่นหาตัวเลขในสลิปให้อยู่นะ..."
    : summary.count === 0
      ? "เดือนนี้ยังว่างอยู่เลย ส่งสลิปมาให้น้องหมาช่วยจดได้เลย"
      : summary.balance > 0 && summary.income > 0
        ? `เดือนนี้เหลือเก็บ ${formatBaht(summary.balance)} เก่งมากเลย!`
        : summary.balance < 0 && summary.income > 0
          ? `เดือนนี้ใช้เกินรายรับอยู่ ${formatBaht(Math.abs(summary.balance))} นะ`
          : `เดือนนี้จดไปแล้ว ${summary.count} รายการ ยอดจ่ายรวม ${formatBaht(summary.expense)}`;

  const totalFlow = summary.income + summary.expense;
  const expenseRatio =
    totalFlow > 0 ? Math.min(100, Math.round((summary.expense / totalFlow) * 100)) : 0;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] transition-colors">
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex shrink-0 items-center gap-2.5">
            <DogMascot mood={ocrProcessing ? "sniffing" : "happy"} size={38} />
            <h1 className="font-brand text-lg font-extrabold tracking-tight text-[var(--text-ink)]">
              DogSearch
            </h1>
          </div>

          {/* Month switcher pill integrated in Desktop header */}
          <div className="hidden items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1 md:flex">
            <button
              type="button"
              onClick={() => setMonth((prev) => shiftMonthValue(prev, -1))}
              aria-label="เดือนก่อนหน้า"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-[136px] text-center text-sm font-bold text-[var(--text-ink)]">
              {formatMonthLabel(month)}
            </span>
            <button
              type="button"
              onClick={() => setMonth((prev) => shiftMonthValue(prev, 1))}
              aria-label="เดือนถัดไป"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "สลับเป็นธีมสว่าง" : "สลับเป็นธีมมืด"}
              title={theme === "dark" ? "ธีมสว่าง" : "ธีมมืด"}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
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
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-xs font-semibold text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <FolderSync className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span>โฟลเดอร์</span>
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
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] transition-colors hover:bg-[var(--expense-tint)] hover:text-[var(--expense-ink)]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 pb-20 sm:px-6 sm:py-6">
        {/* Cozy 2-column Hero: Shiba Companion + Summary (Left) | Quick Slip Dropzone (Right) */}
        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <section
            aria-label="สรุปยอดเดือนนี้"
            className="cozy-card flex flex-col justify-between gap-4 rounded-2xl p-5"
          >
            {/* Mobile-only compact Month Switcher */}
            <div className="flex items-center justify-between rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1 md:hidden">
              <button
                type="button"
                onClick={() => setMonth((prev) => shiftMonthValue(prev, -1))}
                aria-label="เดือนก่อนหน้า"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)]"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <span className="text-sm font-bold text-[var(--text-ink)]">
                {formatMonthLabel(month)}
              </span>
              <button
                type="button"
                onClick={() => setMonth((prev) => shiftMonthValue(prev, 1))}
                aria-label="เดือนถัดไป"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)]"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Shiba Companion Greeting Bubble */}
            <div className="flex items-center gap-3.5">
              <DogMascot mood={mascotMood} size={64} className="shrink-0" />
              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-[var(--border-bubble)] bg-[var(--bg-bubble)] px-3.5 py-2.5">
                <p className="text-xs font-bold text-[var(--brand-warm)]">น้องหมา DogSearch</p>
                <p className="mt-0.5 text-sm leading-snug font-medium text-[var(--text-ink)]">
                  {companionSpeech}
                </p>
              </div>
            </div>

            {/* 3 Pastel Summary Tiles */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-[var(--expense-tint)] px-3 py-3 sm:px-4">
                <p className="text-xs font-semibold text-[var(--expense-ink)]">จ่ายไป</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-[var(--expense)] sm:text-lg">
                  {formatBaht(summary.expense)}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--income-tint)] px-3 py-3 sm:px-4">
                <p className="text-xs font-semibold text-[var(--accent-ink)]">รายรับ</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-[var(--income)] sm:text-lg">
                  {formatBaht(summary.income)}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-3 sm:px-4">
                <p className="text-xs font-semibold text-[var(--text-muted)]">คงเหลือ</p>
                <p
                  className={`mt-1 truncate font-mono text-sm font-bold sm:text-lg ${
                    summary.balance < 0 ? "text-[var(--expense)]" : "text-[var(--text-ink)]"
                  }`}
                >
                  {summary.balance < 0
                    ? `-${formatBaht(Math.abs(summary.balance))}`
                    : formatBaht(summary.balance)}
                </p>
              </div>
            </div>

            {/* Visual Spending vs Income Balance Bar */}
            {totalFlow > 0 && (
              <div className="space-y-1.5">
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--income-tint)]">
                  <div
                    className="h-full rounded-full bg-[var(--expense)] transition-[width] duration-300"
                    style={{ width: `${expenseRatio}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                  <span>สัดส่วนรายจ่าย {expenseRatio}%</span>
                  <span>รายรับ {100 - expenseRatio}%</span>
                </div>
              </div>
            )}
          </section>

          <SlipDropzone
            isProcessing={ocrProcessing}
            progressPercent={ocrPercent}
            progressStage={ocrStage}
            batchStatusText={batchStatusText}
            canCancel={ocrProcessing && batchStatusText !== null}
            onCancel={handleCancelOcr}
            onFilesSelected={handleFilesSelected}
            onOpenManualEntry={() => setQuickEntryOpen(true)}
          />
        </div>

        {/* Verification Form appears ONLY when a slip needs manual input */}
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

        {/* Scannable 7-day / Paginated Sortable Data Table */}
        <TransactionTable
          month={month}
          transactions={transactions}
          loading={loadingTx}
          error={txError}
          onRetry={() => void loadMonthData(month)}
          onEdit={(tx) => setEditingTx(tx)}
          onDelete={(tx) => setDeletingTx(tx)}
        />
      </main>

      <QuickEntryModal
        open={quickEntryOpen}
        submitting={submittingForm}
        onClose={() => setQuickEntryOpen(false)}
        onSubmit={handleCreateTransaction}
      />

      <FolderWatcherPanel
        open={foldersOpen}
        onClose={() => setFoldersOpen(false)}
        ocrProcessing={ocrProcessing}
        autoSave={autoSave}
        onToggleAutoSave={toggleAutoSave}
        onActiveCountChange={setActiveFolderCount}
        onNewSlipsDetected={(files) => {
          void handleFilesSelected(files);
        }}
        onNotify={pushToast}
      />

      <EditTransactionModal
        transaction={editingTx}
        saving={savingEdit}
        onClose={() => setEditingTx(null)}
        onSave={handleSaveEdit}
      />

      <ConfirmDeleteModal
        transaction={deletingTx}
        deleting={confirmingDelete}
        onClose={() => setDeletingTx(null)}
        onConfirm={handleConfirmDelete}
      />

      <ToastContainer
        toasts={toasts}
        avoidBottom={Boolean(quickEntryOpen || foldersOpen || editingTx || deletingTx)}
        onDismiss={dismissToast}
      />
    </div>
  );
}
export default App;
