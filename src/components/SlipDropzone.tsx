import { useRef, useState, type DragEvent } from "react";
import { ImagePlus, Loader2, Plus, ShieldCheck } from "lucide-react";
import { isSupportedSlipImage, normalizeImageFile } from "../lib/folderWatcher";

interface SlipDropzoneProps {
  isProcessing: boolean;
  progressPercent: number;
  progressStage: string;
  batchStatusText: string | null;
  canCancel?: boolean;
  onCancel?: () => void;
  onFilesSelected: (files: File[]) => void;
  onOpenManualEntry: () => void;
}

export function SlipDropzone({
  isProcessing,
  progressPercent,
  progressStage,
  batchStatusText,
  canCancel = false,
  onCancel,
  onFilesSelected,
  onOpenManualEntry,
}: SlipDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  function extractImages(fileList: FileList | null): File[] {
    if (!fileList) return [];
    return Array.from(fileList)
      .filter((file) => isSupportedSlipImage(file))
      .map((file) => normalizeImageFile(file));
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (isProcessing) return;
    const files = extractImages(event.dataTransfer.files);
    if (files.length > 0) {
      onFilesSelected(files);
    }
  }

  return (
    <section
      aria-label="เพิ่มสลิปหรือจดรายการ"
      onDragOver={(event) => {
        event.preventDefault();
        if (!isProcessing) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`cozy-card flex flex-col justify-between rounded-2xl p-5 transition-colors ${
        isDragging ? "border-[var(--accent-text)] bg-[var(--accent-tint)]" : ""
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        disabled={isProcessing}
        onChange={(event) => {
          const files = extractImages(event.target.files);
          if (files.length > 0) {
            onFilesSelected(files);
          }
          event.target.value = "";
        }}
        className="sr-only"
        id="slip-file-input"
      />

      {isProcessing ? (
        <div className="flex flex-1 flex-col justify-center py-4" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-2 font-semibold text-[var(--text-ink)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
              {batchStatusText ? `${batchStatusText} (${progressStage})` : progressStage}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[var(--accent-text)]">
                {progressPercent}%
              </span>
              {canCancel && onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="inline-flex h-8 items-center rounded-full border border-[var(--expense)]/40 bg-[var(--expense-tint)] px-3 text-xs font-semibold text-[var(--expense-ink)] hover:opacity-90"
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
            aria-valuenow={progressPercent}
            aria-label="ความคืบหน้าการอ่านสลิป"
            className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
          >
            <div
              className="h-full rounded-full bg-[var(--accent-text)] transition-[width] duration-150"
              style={{ width: `${Math.max(8, Math.min(100, progressPercent))}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs text-[var(--text-muted)]">
            น้องหมากำลังอ่านสลิปบนเครื่องของคุณ (ไม่มีการอัปโหลดรูปภาพ)
          </p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--text-ink)]">ส่งสลิปให้น้องหมาช่วยจด</h2>
              <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                อ่านในเครื่อง 100% ลากวางหรือกด Ctrl+V ได้เลย
              </p>
            </div>
          </div>

          <div className="rounded-xl border-2 border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 p-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[#FFFFFF] shadow-[0_2px_0_#135232] transition-all hover:bg-[var(--accent-hover)] active:translate-y-[1px]"
            >
              <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              เลือกสลิป (อ่านแล้วบันทึกเลย)
            </button>

            <button
              type="button"
              onClick={onOpenManualEntry}
              className="mt-2.5 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              จดรายการเอง (เงินสด / รายรับ)
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
