import { useRef, useState, type DragEvent } from "react";
import { ClipboardPaste, FileImage, ShieldCheck, Upload, Zap } from "lucide-react";
import { isSupportedSlipImage, normalizeImageFile } from "../lib/folderWatcher";
import type { OcrSpeedMode } from "../types";

interface SlipDropzoneProps {
  isProcessing: boolean;
  progressPercent: number;
  progressStage: string;
  batchStatusText: string | null;
  ocrMode: OcrSpeedMode;
  onOcrModeChange: (mode: OcrSpeedMode) => void;
  onFilesSelected: (files: File[]) => void;
}

export function SlipDropzone({
  isProcessing,
  progressPercent,
  progressStage,
  batchStatusText,
  ocrMode,
  onOcrModeChange,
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
    <section
      aria-label="นำเข้าสลิปธนาคาร"
      className="border border-[#D8D8D2] bg-[#FFFFFF]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8D8D2] px-4 py-3">
        <div className="flex items-center gap-2">
          <FileImage className="h-4 w-4 text-[#166534]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#141413]">อ่านสลิปธนาคาร (OCR ในเครื่อง)</h2>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#166534]">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          ไม่ส่งรูปขึ้นเซิร์ฟเวอร์
        </span>
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border border-[#D8D8D2] bg-[#F7F7F5] px-3 py-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#57564F]">
            <Zap className="h-3.5 w-3.5 text-[#166534]" aria-hidden="true" />
            โหมดความเร็ว OCR:
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="เลือกโหมดความเร็ว OCR">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => onOcrModeChange("tha+eng")}
              aria-pressed={ocrMode === "tha+eng"}
              className={`h-9 rounded-sm border px-2.5 text-xs font-medium ${
                ocrMode === "tha+eng"
                  ? "border-[#166534] bg-[#ECFDF3] text-[#14532D]"
                  : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F] hover:bg-[#EFEFEA]"
              }`}
            >
              ไทย + อังกฤษ (Fast)
            </button>
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => onOcrModeChange("eng")}
              aria-pressed={ocrMode === "eng"}
              className={`h-9 rounded-sm border px-2.5 text-xs font-medium ${
                ocrMode === "eng"
                  ? "border-[#166534] bg-[#ECFDF3] text-[#14532D]"
                  : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F] hover:bg-[#EFEFEA]"
              }`}
            >
              เร็วพิเศษ (ยอดเงิน/อังกฤษ &lt;1 วิ)
            </button>
          </div>
        </div>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!isProcessing) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`border border-dashed px-4 py-6 text-center transition-colors ${
            isDragging
              ? "border-[#166534] bg-[#ECFDF3]"
              : "border-[#B8B8B0] bg-[#F7F7F5]"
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

          <p className="text-sm font-medium text-[#141413]">
            ลากไฟล์สลิปมาวาง หรือกดเลือกได้หลายรูปพร้อมกัน
          </p>
          <p className="mt-1 inline-flex items-center justify-center gap-1.5 text-xs text-[#57564F]">
            <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
            รองรับการกด Ctrl+V วางรูปจากคลิปบอร์ดได้ทันที
          </p>

          <div className="mt-4 flex justify-center">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-11 items-center gap-2 rounded-sm bg-[#141413] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#2A2A27] disabled:opacity-50"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {isProcessing ? "กำลังอ่านสลิป..." : "เลือกรูปสลิป"}
            </button>
          </div>
        </div>

        {isProcessing && (
          <div className="mt-3 border border-[#D8D8D2] bg-[#F7F7F5] p-3" aria-live="polite">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#141413]">
                {batchStatusText ? `${batchStatusText}: ${progressStage}` : progressStage}
              </span>
              <span className="font-mono font-semibold text-[#166534]">{progressPercent}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
              aria-label="ความคืบหน้าการอ่านสลิป"
              className="mt-2 h-2 w-full bg-[#D8D8D2]"
            >
              <div
                className="h-full bg-[#166534] transition-[width] duration-150"
                style={{ width: `${Math.max(4, Math.min(100, progressPercent))}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
