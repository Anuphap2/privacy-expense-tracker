import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ShieldCheck } from "lucide-react";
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
import { SlipDropzone } from "./components/SlipDropzone";
import { ToastContainer, type ToastItem, type ToastVariant } from "./components/ToastContainer";
import { VerificationForm, type QueuedSlipItem } from "./components/VerificationForm";
import { TransactionTable } from "./components/TransactionTable";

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

  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const slipQueueRef = useRef<QueuedSlipItem[]>([]);
  slipQueueRef.current = slipQueue;

  const pushToast = useCallback((variant: ToastVariant, title: string, description?: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { id, variant, title, description }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Revoke any remaining ObjectURLs on unmount
  useEffect(() => {
    return () => {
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
      setTxError(err instanceof Error ? err.message : "โหลดข้อมูลรายการไม่สำเร็จ");
    } finally {
      setLoadingTx(false);
    }
  }, []);

  useEffect(() => {
    void loadMonthData(month);
  }, [month, loadMonthData]);

  // Pre-warm Fast OCR worker in the background so first slip reads immediately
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
        pushToast("warning", "ไม่พบไฟล์รูปภาพ", "กรุณาเลือกไฟล์รูปสลิป (.png, .jpg, .webp)");
        return;
      }

      setOcrProcessing(true);
      setOcrPercent(2);
      setOcrStage("กำลังเริ่มต้น OCR บนเครื่อง...");
      setDuplicateWarning(null);

      const session = createSlipOcrSession();
      let queuedCount = 0;
      let savedCount = 0;
      let savedAmountSum = 0;
      let duplicateCount = 0;
      let latestSavedMonth: string | null = null;
      let totalDurationMs = 0;

      try {
        for (let i = 0; i < images.length; i += 1) {
          const file = images[i];
          setBatchStatusText(images.length > 1 ? `สลิป ${i + 1} / ${images.length}` : null);
          const previewUrl = URL.createObjectURL(file);

          try {
            const parsed = await session.readSlip(file, ({ percent, stage }) => {
              setOcrPercent(percent);
              setOcrStage(stage);
            });

            totalDurationMs += parsed.durationMs ?? 0;

            if (autoSave && parsed.amount !== null && parsed.amount > 0) {
              setOcrStage("กำลังบันทึกลง D1 อัตโนมัติ...");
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

                const txBangkok = new Date(
                  new Date(created.transaction_date).getTime() + 7 * 60 * 60 * 1000
                );
                latestSavedMonth = `${txBangkok.getUTCFullYear()}-${String(
                  txBangkok.getUTCMonth() + 1
                ).padStart(2, "0")}`;
                continue;
              } catch (saveErr) {
                if (saveErr instanceof ApiError && saveErr.status === 409) {
                  URL.revokeObjectURL(previewUrl);
                  duplicateCount += 1;
                  continue;
                }
                // Fall back to manual verification queue if network/server failed
                pushToast(
                  "warning",
                  `บันทึกอัตโนมัติไม่สำเร็จ: ${file.name}`,
                  saveErr instanceof Error ? saveErr.message : "ส่งเข้าคิวให้ตรวจสอบแทน"
                );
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
          } catch (err) {
            URL.revokeObjectURL(previewUrl);
            pushToast(
              "error",
              `อ่านสลิปไม่สำเร็จ: ${file.name || "รูปภาพ"}`,
              err instanceof Error ? err.message : "ไม่สามารถประมวลผลภาพนี้ได้"
            );
          }
        }

        if (savedCount > 0) {
          if (latestSavedMonth && latestSavedMonth !== month) {
            setMonth(latestSavedMonth);
          } else {
            await loadMonthData(month);
          }
        }

        const secs = (totalDurationMs / 1000).toFixed(1);
        if (savedCount > 0) {
          const extras: string[] = [];
          if (duplicateCount > 0) extras.push(`ข้ามซ้ำ ${duplicateCount} ใบ`);
          if (queuedCount > 0) extras.push(`อ่านยอดไม่ได้ รอตรวจเอง ${queuedCount} ใบ`);
          pushToast(
            "success",
            `บันทึกอัตโนมัติแล้ว ${savedCount} ใบ (${formatBaht(savedAmountSum)} | ${secs} วิ)`,
            extras.length > 0 ? extras.join(" | ") : "กดไอคอนดินสอในตารางเพื่อแก้หมวดหมู่หรือโน้ตได้ทุกเมื่อ"
          );
        } else if (duplicateCount > 0 && queuedCount === 0) {
          pushToast(
            "warning",
            `ข้ามสลิปซ้ำทั้งหมด ${duplicateCount} ใบ (${secs} วิ)`,
            "สลิปเหล่านี้ถูกบันทึกไว้ใน D1 แล้ว"
          );
        } else if (queuedCount > 0) {
          pushToast(
            "info",
            autoSave
              ? `อ่านยอดเงินไม่พบ ${queuedCount} ใบ (${secs} วิ)`
              : `อ่านสลิปเสร็จแล้ว ${queuedCount} ใบ (${secs} วิ)`,
            "กรุณาตรวจสอบหรือกรอกยอดเงินด้านล่างแล้วกดบันทึก"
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
        pushToast("info", `รับสลิปจากการแชร์ ${files.length} ใบ`, "กำลังอ่านข้อความในเครื่อง...");
        void handleFilesSelected(files);
      }
    });
  }, [handleFilesSelected, pushToast]);

  // Global Ctrl+V clipboard paste listener for slip images
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (editingTx || deletingTx || ocrProcessing) return;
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
  }, [editingTx, deletingTx, ocrProcessing, handleFilesSelected]);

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

  async function handleCreateTransaction(input: CreateTransactionInput) {
    setSubmittingForm(true);
    setDuplicateWarning(null);

    try {
      const created = await createTransaction(input);
      if (activeSlip) {
        removeHeadSlip();
      }
      pushToast(
        "success",
        "บันทึกรายการเรียบร้อย",
        `${created.category} ${formatBaht(created.amount)}`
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
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setDuplicateWarning(err.message);
          pushToast(
            "warning",
            "ตรวจพบสลิปซ้ำ",
            "สลิปนี้มีแฮชตรงกับรายการที่เคยบันทึกไว้แล้วใน D1"
          );
          return;
        }
        pushToast("error", "บันทึกรายการไม่สำเร็จ", err.message);
        return;
      }
      pushToast("error", "บันทึกรายการไม่สำเร็จ", "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setSubmittingForm(false);
    }
  }

  async function handleSaveEdit(id: string, input: UpdateTransactionInput) {
    setSavingEdit(true);
    try {
      await updateTransaction(id, input);
      setEditingTx(null);
      pushToast("success", "อัปเดตรายการเรียบร้อย");
      await loadMonthData(month);
    } catch (err) {
      pushToast(
        "error",
        "แก้ไขรายการไม่สำเร็จ",
        err instanceof Error ? err.message : "เกิดข้อผิดพลาด"
      );
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete(id: string) {
    setConfirmingDelete(true);
    try {
      await deleteTransaction(id);
      setDeletingTx(null);
      pushToast("success", "ลบรายการเรียบร้อย");
      await loadMonthData(month);
    } catch (err) {
      pushToast("error", "ลบรายการไม่สำเร็จ", err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
    } finally {
      setConfirmingDelete(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#141413]">
      <header className="border-b border-[#141413] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-mono text-base font-bold tracking-tight text-[#141413]">
                SlipLedger
              </h1>
              <span className="inline-flex items-center gap-1 border border-[#166534]/35 bg-[#ECFDF3] px-2 py-0.5 text-[11px] font-medium text-[#14532D]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                OCR ในเครื่อง 100%
              </span>
            </div>
            <p className="text-xs text-[#57564F]">บันทึกรายรับรายจ่ายส่วนตัวบน Cloudflare D1</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-5 pb-16">
        {/* Month navigation + Summary strip */}
        <section aria-label="สรุปยอดประจำเดือน" className="border border-[#141413] bg-[#FFFFFF]">
          <div className="flex items-center justify-between border-b border-[#D8D8D2] px-3 py-2">
            <button
              type="button"
              onClick={() => setMonth((prev) => shiftMonthValue(prev, -1))}
              aria-label="เดือนก่อนหน้า"
              className="flex h-11 w-11 items-center justify-center text-[#141413] hover:bg-[#EFEFEA]"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2 text-center">
              <span className="text-base font-bold text-[#141413]">{formatMonthLabel(month)}</span>
              <input
                type="month"
                aria-label="เลือกเดือน"
                value={month}
                onChange={(e) => {
                  if (e.target.value) setMonth(e.target.value);
                }}
                className="h-9 rounded-sm border border-[#D8D8D2] bg-[#F7F7F5] px-2 font-mono text-xs text-[#57564F]"
              />
            </div>

            <button
              type="button"
              onClick={() => setMonth((prev) => shiftMonthValue(prev, 1))}
              aria-label="เดือนถัดไป"
              className="flex h-11 w-11 items-center justify-center text-[#141413] hover:bg-[#EFEFEA]"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid divide-y divide-[#D8D8D2] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-4">
              <p className="text-xs font-medium text-[#57564F]">รายรับรวม</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#15803D]">
                {formatBaht(summary.income)}
              </p>
            </div>
            <div className="px-4 py-4">
              <p className="text-xs font-medium text-[#57564F]">รายจ่ายรวม</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#B91C1C]">
                {formatBaht(summary.expense)}
              </p>
            </div>
            <div className="bg-[#F7F7F5] px-4 py-4">
              <p className="text-xs font-medium text-[#57564F]">คงเหลือสุทธิ</p>
              <p
                className={`mt-1 font-mono text-xl font-bold ${
                  summary.balance < 0 ? "text-[#B91C1C]" : "text-[#141413]"
                }`}
              >
                {summary.balance < 0
                  ? `-${formatBaht(Math.abs(summary.balance))}`
                  : formatBaht(summary.balance)}
              </p>
            </div>
          </div>
        </section>

        {/* Slip Dropzone & OCR Progress */}
        <SlipDropzone
          isProcessing={ocrProcessing}
          progressPercent={ocrPercent}
          progressStage={ocrStage}
          batchStatusText={batchStatusText}
          autoSave={autoSave}
          onToggleAutoSave={toggleAutoSave}
          onFilesSelected={handleFilesSelected}
        />

        {/* Configured Slip Folder Watcher */}
        <FolderWatcherPanel
          ocrProcessing={ocrProcessing}
          onNewSlipsDetected={(files) => {
            void handleFilesSelected(files);
          }}
          onNotify={pushToast}
        />

        {/* Human-in-the-loop Verification / Manual Entry Form */}
        <VerificationForm
          activeSlip={activeSlip}
          queueCount={slipQueue.length}
          submitting={submittingForm}
          duplicateWarning={duplicateWarning}
          onSubmit={handleCreateTransaction}
          onSkipSlip={removeHeadSlip}
          onClearAllSlips={clearAllSlips}
        />

        {/* Sharp Ledger Table */}
        <TransactionTable
          transactions={transactions}
          loading={loadingTx}
          error={txError}
          onRetry={() => void loadMonthData(month)}
          onEdit={(tx) => setEditingTx(tx)}
          onDelete={(tx) => setDeletingTx(tx)}
        />
      </main>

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

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
export default App;
