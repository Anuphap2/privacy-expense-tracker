import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FolderSync, Plus } from "lucide-react";
import {
  ApiError,
  createTransaction,
  deleteTransaction,
  fetchTransactions,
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
import { createSlipOcrSession, prewarmSlipOcr } from "./lib/slipReader";
import type {
  CreateTransactionInput,
  MonthlySummary,
  Transaction,
  UpdateTransactionInput,
} from "./types";
import { ConfirmDeleteModal } from "./components/ConfirmDeleteModal";
import { EditTransactionModal } from "./components/EditTransactionModal";
import { FolderWatcherPanel } from "./components/FolderWatcherPanel";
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
  const [month, setMonth] = useState<string>(() => getCurrentMonthValue());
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
      setTxError(err instanceof Error ? err.message : "โหลดรายการไม่สำเร็จ");
    } finally {
      setLoadingTx(false);
    }
  }, []);

  useEffect(() => {
    void loadMonthData(month);
  }, [month, loadMonthData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      prewarmSlipOcr();
    }, 800);
    return () => window.clearTimeout(timer);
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
      setOcrStage("กำลังอ่านสลิป...");
      setDuplicateWarning(null);

      const session = createSlipOcrSession();
      let queuedCount = 0;
      let savedCount = 0;
      let savedAmountSum = 0;
      let duplicateCount = 0;
      let latestSavedMonth: string | null = null;
      let latestSavedMs = -Infinity;
      let lastSavedLabel: string | null = null;
      let wasCancelled = false;

      try {
        for (let i = 0; i < images.length; i += 1) {
          if (ocrCancelRef.current) {
            wasCancelled = true;
            break;
          }
          const file = images[i];
          setBatchStatusText(images.length > 1 ? `ใบที่ ${i + 1}/${images.length}` : null);
          const previewUrl = URL.createObjectURL(file);

          try {
            const parsed = await session.readSlip(file, ({ percent, stage }) => {
              setOcrPercent(percent);
              setOcrStage(stage);
            });

            if (autoSave && parsed.amount !== null && parsed.amount > 0) {
              setOcrStage("กำลังบันทึก...");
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
                continue;
              } catch (saveErr) {
                if (saveErr instanceof ApiError && saveErr.status === 409) {
                  URL.revokeObjectURL(previewUrl);
                  duplicateCount += 1;
                  continue;
                }
              }
            }

            const item: QueuedSlipItem = {
              queueId: crypto.randomUUID(),
              fileName: file.name || `slip-${i + 1}.png`,
              previewUrl,
              parsed,
            };

            setSlipQueue((prev) => [...prev, item]);
            queuedCount += 1;
          } catch {
            URL.revokeObjectURL(previewUrl);
            pushToast("error", `อ่านรูป ${file.name || "นี้"} ไม่ได้`);
          }
        }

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
        await session.terminate();
        setOcrProcessing(false);
        setOcrPercent(0);
        setOcrStage("");
        setBatchStatusText(null);
      }
    },
    [autoSave, loadMonthData, month, pushToast]
  );

  // Consume shared images from PWA Web Share Target (?shared=true)
  useEffect(() => {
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
  }, [handleFilesSelected]);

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

  return (
    <div className="min-h-screen bg-[#F6F6F3] text-[#181816]">
      <header className="sticky top-0 z-30 border-b border-[#E4E4DE] bg-[#FFFFFF]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-2 px-4">
          <h1 className="text-base font-bold tracking-tight text-[#181816]">SlipLedger</h1>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFoldersOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E4E4DE] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#181816] transition-colors hover:bg-[#F6F6F3]"
            >
              <FolderSync className="h-4 w-4 text-[#66655E]" aria-hidden="true" />
              <span>โฟลเดอร์</span>
              {activeFolderCount > 0 && (
                <span
                  aria-label={`กำลังเฝ้าดู ${activeFolderCount} โฟลเดอร์`}
                  className="h-2 w-2 rounded-full bg-[#166534]"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setQuickEntryOpen(true)}
              className="inline-flex h-10 items-center gap-1 rounded-lg bg-[#181816] px-3 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#2E2E2A]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>จดเอง</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 py-5 pb-16">
        {/* Month bar + clean 3-metric summary */}
        <section aria-label="สรุปยอดเดือนนี้" className="rounded-xl border border-[#E4E4DE] bg-[#FFFFFF]">
          <div className="flex items-center justify-between border-b border-[#EFEFEB] px-2 py-1.5">
            <button
              type="button"
              onClick={() => setMonth((prev) => shiftMonthValue(prev, -1))}
              aria-label="เดือนก่อนหน้า"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#66655E] hover:bg-[#F6F6F3] hover:text-[#181816]"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>

            <span className="text-sm font-semibold text-[#181816]">{formatMonthLabel(month)}</span>

            <button
              type="button"
              onClick={() => setMonth((prev) => shiftMonthValue(prev, 1))}
              aria-label="เดือนถัดไป"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#66655E] hover:bg-[#F6F6F3] hover:text-[#181816]"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#EFEFEB]">
            <div className="px-3 py-3.5 sm:px-5 sm:py-4">
              <p className="text-xs text-[#66655E]">จ่ายไป</p>
              <p className="mt-1 font-mono text-base font-bold text-[#B91C1C] sm:text-xl">
                {formatBaht(summary.expense)}
              </p>
            </div>
            <div className="px-3 py-3.5 sm:px-5 sm:py-4">
              <p className="text-xs text-[#66655E]">รายรับ</p>
              <p className="mt-1 font-mono text-base font-bold text-[#15803D] sm:text-xl">
                {formatBaht(summary.income)}
              </p>
            </div>
            <div className="px-3 py-3.5 sm:px-5 sm:py-4">
              <p className="text-xs text-[#66655E]">คงเหลือ</p>
              <p
                className={`mt-1 font-mono text-base font-bold sm:text-xl ${
                  summary.balance < 0 ? "text-[#B91C1C]" : "text-[#181816]"
                }`}
              >
                {summary.balance < 0
                  ? `-${formatBaht(Math.abs(summary.balance))}`
                  : formatBaht(summary.balance)}
              </p>
            </div>
          </div>
        </section>

        {/* Primary 1-tap Slip Action */}
        <SlipDropzone
          isProcessing={ocrProcessing}
          progressPercent={ocrPercent}
          progressStage={ocrStage}
          batchStatusText={batchStatusText}
          canCancel={ocrProcessing && batchStatusText !== null}
          onCancel={handleCancelOcr}
          onFilesSelected={handleFilesSelected}
        />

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

        {/* Sharp Ledger Table — visible immediately above the fold */}
        <TransactionTable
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
