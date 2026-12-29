import { useRef, useState, type DragEvent } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import { isSupportedSlipImage, normalizeImageFile } from "../lib/folderWatcher";

interface SlipDropzoneProps {
  isProcessing: boolean;
  progressPercent: number;
  progressStage: string;
  batchStatusText: string | null;
  canCancel?: boolean;
  onCancel?: () => void;
  onFilesSelected: (files: File[]) => void;
}

export function SlipDropzone({
  isProcessing,
  progressPercent,
  progressStage,
  batchStatusText,
  canCancel = false,
  onCancel,
  onFilesSelected,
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
    <div
      onDragOver={(event) => {
        event.preventDefault();
        if (!isProcessing) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`rounded-xl border transition-colors ${
        isDragging
          ? "border-[#166534] bg-[#EDF7F0]"
          : "border-[#E4E4DE] bg-[#FFFFFF]"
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
        <div className="px-4 py-4" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-2 font-medium text-[#181816]">
              <Loader2 className="h-4 w-4 animate-spin text-[#166534]" aria-hidden="true" />
              {batchStatusText ? `${batchStatusText} (${progressStage})` : progressStage}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[#166534]">
                {progressPercent}%
              </span>
              {canCancel && onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="inline-flex h-8 items-center rounded-md border border-[#F5C2C7] bg-[#FDF2F2] px-2.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2]"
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
            className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFEB]"
          >
            <div
              className="h-full rounded-full bg-[#166534] transition-[width] duration-150"
              style={{ width: `${Math.max(6, Math.min(100, progressPercent))}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#166534] px-5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#14532D] active:bg-[#0F3F22] sm:w-auto"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            เพิ่มสลิป (อ่านแล้วบันทึกเลย)
          </button>

          <p className="text-center text-xs text-[#66655E] sm:text-right">
            ลากรูปมาวาง หรือกด <kbd className="rounded border border-[#E4E4DE] bg-[#F6F6F3] px-1.5 py-0.5 font-mono text-[11px] text-[#181816]">Ctrl+V</kbd> วางได้ทันที
          </p>
        </div>
      )}
    </div>
  );
}
